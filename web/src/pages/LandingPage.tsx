import { ButtonLink } from '@components/ui/Button';
import {
  BoxIcon,
  CoinsIcon,
  HistoryIcon,
  type IconProps,
  ScrollIcon,
  ShieldIcon,
  StoreIcon,
} from '@components/ui/icons';
import { type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Marketing entry point. Deliberately makes no API calls — a landing page that
 * depends on the backend being up is a landing page that breaks when it most
 * needs to load.
 */

interface Feature {
  key: 'tenant' | 'roles' | 'stock' | 'money' | 'history' | 'audit';
  icon: ComponentType<IconProps>;
}

const FEATURES: Feature[] = [
  { key: 'tenant', icon: StoreIcon },
  { key: 'roles', icon: ShieldIcon },
  { key: 'stock', icon: BoxIcon },
  { key: 'money', icon: CoinsIcon },
  { key: 'history', icon: HistoryIcon },
  { key: 'audit', icon: ScrollIcon },
];

const STATS = ['exact', 'zero', 'append'] as const;

function FeatureCard({
  featureKey,
  icon: Icon,
}: {
  featureKey: Feature['key'];
  icon: Feature['icon'];
}) {
  const { t } = useTranslation('landing');
  return (
    <article className="group relative rounded-2xl border border-edge-strong bg-card p-6 transition-colors duration-200 hover:border-brand-ring hover:bg-panel">
      <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-indigo-400 ring-1 ring-brand-ring transition-colors group-hover:bg-brand-hover/15">
        <Icon strokeWidth={1.6} className="h-5 w-5" />
      </span>
      <h3 className="mb-1.5 text-base font-semibold text-text-primary">
        {t(`features.${featureKey}.title`)}
      </h3>
      <p className="text-sm leading-relaxed text-text-muted">
        {t(`features.${featureKey}.description`)}
      </p>
    </article>
  );
}

export function LandingPage() {
  const { t } = useTranslation('landing');
  return (
    <div className="flex flex-1 flex-col">
      {/* ---- Hero ---- */}
      <section className="relative overflow-hidden px-6 pt-20 pb-16 sm:pt-28 sm:pb-20">
        {/* Ambient glow + grid. Pointer-events-none so it never eats a click. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(99,102,241,0.18),transparent_70%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 mask-[radial-gradient(ellipse_50%_40%_at_50%_0%,black,transparent)] bg-[linear-gradient(to_right,rgba(148,163,184,0.07)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.07)_1px,transparent_1px)] bg-size-[56px_56px]"
        />

        <div className="relative mx-auto flex max-w-3xl flex-col items-center text-center">
          <span className="mb-6 inline-flex items-center gap-2 rounded-full border border-edge-strong bg-panel px-3 py-1 text-xs font-medium text-text-secondary backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            {t('badge')}
          </span>

          <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-6xl">
            {t('heroBefore')}{' '}
            <span className="bg-linear-to-r from-indigo-400 via-purple-400 to-indigo-400 bg-clip-text text-transparent">
              {t('heroHighlight')}
            </span>
          </h1>

          <p className="mt-6 max-w-xl text-base leading-relaxed text-pretty text-text-muted sm:text-lg">
            {t('heroBody')}
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <ButtonLink to="/login" size="lg">
              {t('getStarted')}
            </ButtonLink>
          </div>

          <dl className="mt-14 grid w-full grid-cols-3 gap-4 border-t border-edge pt-8">
            {STATS.map((stat) => (
              <div key={stat} className="flex flex-col items-center gap-1">
                <dt className="text-xl font-semibold text-text-primary sm:text-2xl">
                  {t(`stats.${stat}.value`)}
                </dt>
                <dd className="text-center text-xs text-text-muted">{t(`stats.${stat}.label`)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ---- Features ---- */}
      <section className="border-t border-edge px-6 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto mb-14 max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {t('featuresTitle')}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-text-muted sm:text-base">
              {t('featuresBody')}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <FeatureCard key={feature.key} featureKey={feature.key} icon={feature.icon} />
            ))}
          </div>
        </div>
      </section>

      {/* ---- Closing call to action ---- */}
      <section className="border-t border-edge px-6 py-20">
        <div className="relative mx-auto max-w-4xl overflow-hidden rounded-3xl border border-edge-strong bg-card px-8 py-14 text-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_50%_100%,rgba(139,92,246,0.16),transparent_70%)]"
          />
          <div className="relative">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('ctaTitle')}</h2>
            <p className="mx-auto mt-3 max-w-md text-sm text-text-muted">{t('ctaBody')}</p>
            <ButtonLink to="/login" size="lg" className="mt-8">
              {t('ctaButton')}
            </ButtonLink>
          </div>
        </div>
      </section>
    </div>
  );
}
