import type {
  Distribution,
  ElectricityComparison,
  ElectricityGroup,
  HouseholdProfile,
} from '@p1/shared';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Band, BandLegend, cbsBand, ProfileList } from '../gas/Comparison';
import { profileSummary } from '../gas/profileText';

const whole = (v: number) => Math.round(v).toLocaleString('nl-NL');
const kwh = (v: number) => `${whole(v)} kWh`;

/** The group profile in words, with the flags that have no CBS class. */
function groupSummary(profile: ElectricityGroup, t: TFunction): string {
  const flags = (['ev', 'heatPump', 'battery'] as const).flatMap((field) =>
    profile[field] === undefined
      ? []
      : [`${t(`profile.${field}`)}: ${t(profile[field] ? 'profile.yes' : 'profile.no')}`],
  );
  return [profileSummary(profile, t), ...flags].filter(Boolean).join(', ');
}

function AppComparison({
  title,
  distribution,
  own,
}: {
  title: string;
  distribution: Distribution;
  own: number | null;
}) {
  const { t } = useTranslation();
  return (
    <div className="gas-compare">
      <h3>{title}</h3>
      <p className="gas-compare__lead">
        {distribution.percentile === null
          ? t('electricity.compareNoOwn', { count: distribution.n })
          : t('electricity.comparePercentile', {
              share: 100 - distribution.percentile,
              count: distribution.n,
            })}
      </p>
      <Band
        values={distribution}
        own={own}
        format={kwh}
        label={t('gas.bandLabel', { median: whole(distribution.p50) })}
      />
    </div>
  );
}

/** The household's own yearly import against the app households and CBS (docs/design/2026-12-11-electricity-analysis.md §6). */
export default function Comparison({
  comparison,
  profile,
  homeEstimated = false,
}: {
  comparison: ElectricityComparison;
  profile: HouseholdProfile;
  /** Whether the home charging that was subtracted is an estimate (else entered). */
  homeEstimated?: boolean;
}) {
  const { t } = useTranslation();
  const { own, all, group, cbs } = comparison;
  const label = (median: number) => t('gas.bandLabel', { median: whole(median) });
  return (
    <div className="gas-comparison">
      <p>
        {own === null
          ? t('electricity.compareOwnUnknown')
          : t('electricity.compareOwnReference', { kwh: whole(own.importKwh) })}
      </p>
      {own !== null && own.homeChargingKwh > 0 && (
        <p className="history-hint">
          {t(
            homeEstimated ? 'electricity.homeChargingEstimated' : 'electricity.homeChargingEntered',
            {
              kwh: whole(own.homeChargingKwh),
            },
          )}
        </p>
      )}
      {all ? (
        <AppComparison
          title={t('electricity.compareAll')}
          distribution={all}
          own={own?.importKwh ?? null}
        />
      ) : (
        <p className="history-hint">{t('electricity.compareTooFew')}</p>
      )}
      {group && (
        <AppComparison
          title={t('electricity.compareGroup', { group: groupSummary(group.profile, t) })}
          distribution={group}
          own={own?.importKwh ?? null}
        />
      )}
      {comparison.shared && !group && (
        <p className="history-hint">{t('electricity.groupTooSmall')}</p>
      )}
      {cbs ? (
        <div className="gas-compare">
          <h3>{t('electricity.compareCbs', { year: cbs.year })}</h3>
          <ProfileList profile={cbs.profile} empty="electricity.allDwellings" />
          <p className="gas-compare__lead">
            {t('electricity.compareCbsMean', {
              mean: whole(cbs.delivery.mean),
              median: whole(cbs.delivery.p50),
            })}
          </p>
          <Band
            values={cbsBand(cbs.delivery)}
            own={own?.importKwh ?? null}
            format={kwh}
            label={label(cbs.delivery.p50)}
          />
          {cbs.perResident && (
            <>
              <p className="gas-compare__lead">
                {own?.perResidentKwh == null
                  ? t('electricity.compareCbsPerResidentMedian', {
                      median: whole(cbs.perResident.p50),
                    })
                  : t('electricity.compareCbsPerResident', {
                      own: whole(own.perResidentKwh),
                      median: whole(cbs.perResident.p50),
                    })}
              </p>
              <Band
                values={cbsBand(cbs.perResident)}
                own={own?.perResidentKwh ?? null}
                format={kwh}
                label={label(cbs.perResident.p50)}
              />
            </>
          )}
          {cbs.net && (
            <>
              <p className="gas-compare__lead">
                {own?.netKwh == null
                  ? t('electricity.compareCbsNetMedian', { median: whole(cbs.net.p50) })
                  : t('electricity.compareCbsNet', {
                      own: whole(own.netKwh),
                      median: whole(cbs.net.p50),
                    })}
              </p>
              <Band
                values={cbsBand(cbs.net)}
                own={own?.netKwh ?? null}
                format={kwh}
                label={label(cbs.net.p50)}
              />
            </>
          )}
          <p className="history-hint">
            {profile.ev === true || profile.heating === 'heatpump'
              ? t('electricity.compareCbsNoteFlags')
              : t('electricity.compareCbsNote')}
          </p>
          {(profile.hotWater === 'electricBoiler' || profile.hotWater === 'heatPumpBoiler') && (
            <p className="history-hint">{t('electricity.hotWaterNote')}</p>
          )}
        </div>
      ) : (
        <p className="history-hint">{t('electricity.compareNoCbs')}</p>
      )}
      <BandLegend />
      <p className="history-hint gas-attribution">{t('electricity.compareAttribution')}</p>
    </div>
  );
}
