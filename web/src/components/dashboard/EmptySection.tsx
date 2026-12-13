import { type ReactNode } from 'react';

/**
 * Placeholder for a section whose API does not exist yet. An honest empty
 * state beats a mocked-up table — nobody mistakes this for working software.
 */
export function EmptySection({ title, description }: { title: string; description: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-edge-strong bg-card px-6 py-16 text-center">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-elevated text-text-muted">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-6 w-6"
          aria-hidden="true"
        >
          <path d="M3 13h5l1.5 3h5l1.5-3h5M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6l2.5-8z" />
        </svg>
      </span>
      <h2 className="text-base font-semibold text-text-secondary">{title}</h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-text-muted">{description}</p>
    </div>
  );
}
