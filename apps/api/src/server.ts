import path from 'node:path';
import Fastify, { type FastifyError } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { API_BASE, VERSION_HEADER, type ErrorResponse } from '@p1/shared';
import pkg from '../package.json' with { type: 'json' };
import type { Config } from './config';
import { CapabilityService } from './data/capabilities';
import { FakeDataSource } from './data/fake';
import { InfluxDataSource } from './data/influx';
import type { HouseholdDataSource } from './data/source';
import { loggerOptions } from './logging';
import { healthRoutes } from './routes/health';
import { HistoryService } from './history/service';
import { historyRoutes } from './routes/history';
import { AdminSessions } from './admin/sessions';
import { backupDaily, openDatabase } from './db/database';
import { PresetRepository } from './db/presets';
import { ElectricitySettingsStore } from './db/electricity-settings';
import { GasSettingsStore } from './db/gas-settings';
import { HouseholdStore } from './db/household';
import { NameStore } from './db/names';
import { NAME_WRITES_PER_HOUR, nameRoutes } from './routes/name';
import { adminRoutes, presetRoutes } from './routes/presets';
import { SETTINGS_WRITES_PER_HOUR, settingsRoutes } from './routes/settings';
import { BatteryService } from './battery/service';
import { BatteryRepository } from './db/battery';
import { SolarRepository } from './db/solar';
import { TariffRepository } from './db/tariffs';
import { liveRoutes } from './routes/live';
import { logsRoutes } from './routes/logs';
import { LogPoller } from './logs/poller';
import { LogService } from './logs/service';
import { CostService } from './costs/service';
import { CostViews } from './costs/views';
import { CostCache } from './db/costs';
import { costRoutes } from './routes/costs';
import { BATTERY_RUNS_PER_HOUR, BATTERY_WRITES_PER_HOUR, batteryRoutes } from './routes/battery';
import { SOLAR_RUNS_PER_HOUR, SOLAR_WRITES_PER_HOUR, solarRoutes } from './routes/solar';
import { SolarService } from './solar/service';
import { TARIFF_WRITES_PER_HOUR, tariffRoutes } from './routes/tariffs';
import { PriceJob, httpFetchers } from './prices/job';
import { InfluxPriceStore, type PriceReader } from './prices/store';
import { sessionRoutes } from './routes/session';
import { STATS_DAYS, statsRoutes } from './routes/stats';
import { UsageTracker } from './usage/tracker';
import { LivePoller } from './live/poller';
import { LiveService } from './live/service';
import { AttemptCounter, SessionStore } from './sessions';
import { gasRoutes } from './routes/gas';
import { electricityRoutes } from './routes/electricity';
import { ElectricityReferenceJob } from './electricity/reference';
import { ElectricityService } from './electricity/service';
import { GasService } from './gas/service';
import { ReferenceJob } from './gas/reference';
import { WeatherService } from './gas/weather';
import { OpenDataJob, httpOpenDataFetchers, type OpenDataFetchers } from './opendata/job';
import { InfluxOpenDataStore, MemoryOpenDataStore, type OpenDataStore } from './opendata/store';

const HOUR_MS = 60 * 60 * 1000;

/** Maps TRUST_PROXY onto Fastify: a hop count becomes a function, a list becomes an array. */
function trustProxy(
  value: Config['TRUST_PROXY'],
): boolean | string | string[] | ((address: string, hop: number) => boolean) {
  if (typeof value === 'number') return (_address, hop) => hop < value;
  if (typeof value === 'string' && value.includes(','))
    return value.split(',').map((part) => part.trim());
  return value;
}

export interface ServerDeps {
  source?: HouseholdDataSource;
  /** Price reader for the cost engine; from PRICES_INFLUX_* otherwise. */
  prices?: PriceReader;
  /** Open-data cache and its fetchers; from OPEN_DATA_INFLUX_* or in memory otherwise. */
  openData?: OpenDataStore;
  openDataFetchers?: OpenDataFetchers;
  /** Overrides for tests. */
  pollIntervalMs?: number;
  heartbeatMs?: number;
}

function createSource(config: Config): HouseholdDataSource {
  const { INFLUX_URL, INFLUX_ORG, INFLUX_BUCKET, INFLUX_TOKEN, INFLUX_TIMEOUT_MS } = config;
  if (INFLUX_URL && INFLUX_ORG && INFLUX_BUCKET && INFLUX_TOKEN) {
    return new InfluxDataSource({
      url: INFLUX_URL,
      org: INFLUX_ORG,
      bucket: INFLUX_BUCKET,
      token: INFLUX_TOKEN,
      timeoutMs: INFLUX_TIMEOUT_MS,
    });
  }
  // Only reachable in tests: loadConfig() requires InfluxDB settings everywhere else.
  return new FakeDataSource();
}

export async function buildServer(config: Config, deps: ServerDeps = {}) {
  const app = Fastify({
    logger: loggerOptions(config),
    trustProxy: trustProxy(config.TRUST_PROXY),
  });
  const source = deps.source ?? createSource(config);

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error.statusCode === 429) {
      return reply.code(429).send({ error: 'rate_limited' } satisfies ErrorResponse);
    }
    if (error.statusCode === 400) {
      return reply.code(400).send({ error: 'invalid_format' } satisfies ErrorResponse);
    }
    return reply.send(error);
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      // HTTPS is enforced by the reverse proxy; upgrading here breaks plain-HTTP LAN testing.
      directives: { 'upgrade-insecure-requests': null },
    },
  });

  // An open app compares this with its own version and then looks for the new one.
  app.addHook('onRequest', (request, reply, done) => {
    if (request.url.startsWith(API_BASE)) reply.header(VERSION_HEADER, pkg.version);
    done();
  });

  await app.register(rateLimit, {
    max: config.RATE_LIMIT_PER_MINUTE,
    timeWindow: '1 minute',
    // Static files of the web app are not limited; only the API is.
    allowList: (request) => !request.url.startsWith(API_BASE),
    errorResponseBuilder: (_request, context) =>
      Object.assign(new Error('rate_limited'), { statusCode: context.statusCode }),
  });

  const capabilities = new CapabilityService(source);
  const live = new LiveService(source);
  const poller = new LivePoller(source, live, app.log, deps.pollIntervalMs);
  app.addHook('onClose', () => poller.stop());
  const logs = new LogService(source);
  const logPoller = new LogPoller(logs, app.log, deps.pollIntervalMs);
  app.addHook('onClose', () => logPoller.stop());

  // App database (tariffs, #36): in memory for tests, a file in DATA_DIR otherwise.
  const db = openDatabase(config.NODE_ENV === 'test' ? ':memory:' : config.DATA_DIR);
  const tariffs = new TariffRepository(db);
  const battery = new BatteryRepository(db);
  const solar = new SolarRepository(db);
  const presets = new PresetRepository(db);
  // Every opened or used session counts its household as an active user (#63).
  const usage = new UsageTracker(db);
  const names = new NameStore(db, (sig) => usage.hash(sig));
  const households = new HouseholdStore(db, (sig) => usage.hash(sig));
  const gasSettings = new GasSettingsStore(db, (sig) => usage.hash(sig), households);
  const electricitySettings = new ElectricitySettingsStore(db);
  const sessions = new SessionStore(config.SESSION_TTL_HOURS * HOUR_MS, undefined, (signature) => {
    try {
      usage.record(signature);
    } catch (error) {
      app.log.error({ err: error }, 'recording app usage failed');
    }
  });
  if (config.NODE_ENV !== 'test') {
    // Hourly: today's backup (once per day) and dropping usage older than 30 days.
    const maintenance = () => {
      try {
        const file = backupDaily(db, config.DATA_DIR);
        if (file) app.log.info({ file }, 'database backup written');
      } catch (error) {
        app.log.error({ err: error }, 'database backup failed');
      }
      try {
        usage.prune(STATS_DAYS);
      } catch (error) {
        app.log.error({ err: error }, 'pruning app usage failed');
      }
    };
    maintenance();
    const maintenanceTimer = setInterval(maintenance, 60 * 60_000);
    maintenanceTimer.unref();
    app.addHook('onClose', () => clearInterval(maintenanceTimer));
  }
  app.addHook('onClose', () => db.close());

  // Price bucket: read by the cost engine (#42); filled by the price job (#33) only where
  // ENTSOE_TOKEN is set (production). Neither runs in tests.
  let priceJob: PriceJob | undefined;
  let prices = deps.prices;
  const { INFLUX_URL, INFLUX_ORG, PRICES_INFLUX_BUCKET, PRICES_INFLUX_TOKEN, ENTSOE_TOKEN } =
    config;
  if (
    config.NODE_ENV !== 'test' &&
    INFLUX_URL &&
    INFLUX_ORG &&
    PRICES_INFLUX_BUCKET &&
    PRICES_INFLUX_TOKEN
  ) {
    const store = new InfluxPriceStore({
      url: INFLUX_URL,
      org: INFLUX_ORG,
      bucket: PRICES_INFLUX_BUCKET,
      token: PRICES_INFLUX_TOKEN,
    });
    prices = store;
    if (ENTSOE_TOKEN) {
      const job = new PriceJob(store, httpFetchers(ENTSOE_TOKEN), app.log, { pauseMs: 2_000 });
      job.start();
      priceJob = job;
      app.addHook('onClose', () => job.stop());
    } else {
      app.log.info('price job disabled (ENTSOE_TOKEN not set)');
    }
    app.addHook('onClose', () => store.close());
  } else if (config.NODE_ENV !== 'test') {
    app.log.info('prices unavailable (PRICES_INFLUX_* not set)');
  }

  // Gas analysis (#68): public KNMI and CBS data cached in the open-data bucket.
  const { OPEN_DATA_INFLUX_BUCKET, OPEN_DATA_INFLUX_TOKEN } = config;
  const openDataStore =
    deps.openData ??
    (config.NODE_ENV !== 'test' &&
    INFLUX_URL &&
    INFLUX_ORG &&
    OPEN_DATA_INFLUX_BUCKET &&
    OPEN_DATA_INFLUX_TOKEN
      ? new InfluxOpenDataStore({
          url: INFLUX_URL,
          org: INFLUX_ORG,
          bucket: OPEN_DATA_INFLUX_BUCKET,
          token: OPEN_DATA_INFLUX_TOKEN,
        })
      : new MemoryOpenDataStore());
  if (openDataStore instanceof MemoryOpenDataStore && config.NODE_ENV !== 'test') {
    app.log.info('open data kept in memory (OPEN_DATA_INFLUX_* not set)');
  }
  app.addHook('onClose', () => openDataStore.close());
  const openData = new OpenDataJob(
    openDataStore,
    deps.openDataFetchers ?? httpOpenDataFetchers(),
    db,
    app.log,
  );
  const weather = new WeatherService(openDataStore);
  openData.onWeather = (station) => weather.invalidate(station);
  const gas = new GasService(
    source,
    weather,
    openDataStore,
    openData,
    db,
    (sig) => usage.hash(sig),
    undefined,
    tariffs,
  );
  if (config.NODE_ENV !== 'test') {
    openData.start();
    const reference = new ReferenceJob(
      source,
      gas,
      openData,
      db,
      (sig) => usage.hash(sig),
      app.log,
    );
    reference.start();
    app.addHook('onClose', () => {
      openData.stop();
      reference.stop();
    });
  }

  const costs = new CostService(source, prices, tariffs, new CostCache(db));
  const costViews = new CostViews(costs);
  const electricity = new ElectricityService(source, costs, () => openData.cbsElectricityRows(), {
    db,
    hash: (sig) => usage.hash(sig),
  });
  if (config.NODE_ENV !== 'test') {
    const electricityReference = new ElectricityReferenceJob(
      source,
      capabilities,
      electricity,
      db,
      app.log,
    );
    electricityReference.start();
    app.addHook('onClose', () => electricityReference.stop());
  }

  await app.register(
    async (api) => {
      await api.register(healthRoutes, {
        source,
        ...(priceJob && { prices: () => priceJob.status() }),
        ...(config.NODE_ENV !== 'test' && { openData: () => openData.status() }),
      });
      await api.register(tariffRoutes, {
        sessions,
        capabilities,
        tariffs,
        writes: new AttemptCounter(HOUR_MS),
        writesPerHour: TARIFF_WRITES_PER_HOUR,
      });
      const batteryService = new BatteryService(source, costs, tariffs, battery);
      await api.register(batteryRoutes, {
        sessions,
        capabilities,
        battery,
        simulation: batteryService,
        runs: new AttemptCounter(HOUR_MS),
        sensitivityRuns: new AttemptCounter(HOUR_MS),
        runsPerHour: BATTERY_RUNS_PER_HOUR,
        writes: new AttemptCounter(HOUR_MS),
        writesPerHour: BATTERY_WRITES_PER_HOUR,
      });
      await api.register(solarRoutes, {
        sessions,
        capabilities,
        solar,
        simulation: new SolarService(batteryService, tariffs, solar, {
          stationOf: (signature, picked) => {
            const station = picked ?? gas.stationOf(signature);
            if (station !== undefined) openData.useStation(station);
            return station;
          },
          hours: (station, from, to) => openDataStore.hourlyRadiation(station, from, to),
        }),
        runs: new AttemptCounter(HOUR_MS),
        runsPerHour: SOLAR_RUNS_PER_HOUR,
        writes: new AttemptCounter(HOUR_MS),
        writesPerHour: SOLAR_WRITES_PER_HOUR,
      });
      await api.register(costRoutes, { sessions, capabilities, costs, views: costViews });
      await api.register(historyRoutes, {
        sessions,
        capabilities,
        history: new HistoryService(source),
        costs: costViews,
        usage: costs,
        tariffs,
        prices,
      });
      await api.register(liveRoutes, {
        tariffs,
        prices,
        sessions,
        capabilities,
        live,
        poller,
        heartbeatMs: deps.heartbeatMs,
      });
      await api.register(logsRoutes, {
        sessions,
        logs,
        poller: logPoller,
        heartbeatMs: deps.heartbeatMs,
      });
      await api.register(presetRoutes, { presets });
      await api.register(adminRoutes, {
        prefix: '/admin',
        presets,
        households,
        sessions: new AdminSessions(),
        passwordHash: config.ADMIN_PASSWORD_HASH,
        loginAttempts: new AttemptCounter(15 * 60 * 1000),
        writes: new AttemptCounter(HOUR_MS),
      });
      await api.register(statsRoutes, { source, usage });
      await api.register(gasRoutes, { sessions, capabilities, gas, settings: gasSettings });
      await api.register(settingsRoutes, {
        sessions,
        capabilities,
        households,
        electricity: electricitySettings,
        writes: new AttemptCounter(HOUR_MS),
        writesPerHour: SETTINGS_WRITES_PER_HOUR,
      });
      await api.register(electricityRoutes, { sessions, capabilities, electricity });
      await api.register(nameRoutes, {
        sessions,
        capabilities,
        names,
        writes: new AttemptCounter(HOUR_MS),
        writesPerHour: NAME_WRITES_PER_HOUR,
      });
      await api.register(sessionRoutes, {
        sessions,
        capabilities,
        names,
        failedLookups: new AttemptCounter(HOUR_MS),
        dailyAttempts: new AttemptCounter(24 * HOUR_MS),
        noMeterLookups: new AttemptCounter(HOUR_MS),
        limits: {
          perMinute: config.SESSION_LIMIT_PER_MINUTE,
          perDay: config.SESSION_LIMIT_PER_DAY,
          failedPerHour: config.FAILED_LOOKUPS_PER_HOUR,
          noMeterPerHour: config.NO_METER_LOOKUPS_PER_HOUR,
        },
      });
    },
    { prefix: API_BASE },
  );

  if (config.NODE_ENV === 'production') {
    await app.register(fastifyStatic, {
      root: path.resolve(config.WEB_DIST),
      setHeaders(reply, filePath) {
        // Vite puts content-hashed files in assets/; everything else must be revalidated.
        const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
        reply.header(
          'Cache-Control',
          immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });

    // SPA fallback: client-side routes get index.html; API routes keep a JSON 404.
    app.setNotFoundHandler((request, reply) => {
      if (request.method !== 'GET' || request.url.startsWith(API_BASE)) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
    });
  }

  return app;
}
