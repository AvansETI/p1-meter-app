import type { ElectricityComparison, HouseholdProfile } from '@p1/shared';
import { useTranslation } from 'react-i18next';
import { Band, BandLegend, cbsBand, ProfileList } from '../gas/Comparison';

const whole = (v: number) => Math.round(v).toLocaleString('nl-NL');
const kwh = (v: number) => `${whole(v)} kWh`;

/** The household's own yearly import against CBS (docs/design/2026-12-11-electricity-analysis.md §6). */
export default function Comparison({
  comparison,
  profile,
}: {
  comparison: ElectricityComparison;
  profile: HouseholdProfile;
}) {
  const { t } = useTranslation();
  const { own, cbs } = comparison;
  const label = (median: number) => t('gas.bandLabel', { median: whole(median) });
  return (
    <div className="gas-comparison">
      <p>
        {own === null
          ? t('electricity.compareOwnUnknown')
          : t('electricity.compareOwnReference', { kwh: whole(own.importKwh) })}
      </p>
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
            {profile.ev === true || profile.heatPump === true
              ? t('electricity.compareCbsNoteFlags')
              : t('electricity.compareCbsNote')}
          </p>
        </div>
      ) : (
        <p className="history-hint">{t('electricity.compareNoCbs')}</p>
      )}
      <BandLegend />
      <p className="history-hint gas-attribution">{t('electricity.compareAttribution')}</p>
    </div>
  );
}
