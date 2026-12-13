import {
  useAdminShop,
  useAdminShopMembers,
  useApproveShop,
  useReactivateShop,
  useRejectShop,
  useRemoveShop,
  useSuspendShop,
} from '@api/admin';
import { type Employee, type MembershipRole } from '@api/memberships';
import { type Shop } from '@api/shops';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Button } from '@components/ui/Button';
import { ArrowLeftIcon, FileIcon, UserIcon } from '@components/ui/icons';
import { PageSkeleton } from '@components/ui/Skeleton';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { formatCurrency, formatDateTime } from '@lib/format';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';

const STATUS_TONE: Record<Shop['status'], StatusTone> = {
  pending: 'neutral',
  active: 'positive',
  rejected: 'negative',
  suspended: 'negative',
  removed: 'negative',
};

const ROLE_TONE: Record<MembershipRole, StatusTone> = {
  owner: 'positive',
  manager: 'neutral',
  salesman: 'neutral',
};

const DOCUMENT_TYPES = ['owner_nid', 'trade_license', 'tin_certificate', 'other'];

export function AdminShopDetailPage() {
  const { t } = useTranslation('admin');
  const { shopUid } = useParams<{ shopUid: string }>();
  const { data, isLoading, isError } = useAdminShop(shopUid ?? null);
  const members = useAdminShopMembers(shopUid ?? null);

  const approveShop = useApproveShop();
  const rejectShop = useRejectShop();
  const suspendShop = useSuspendShop();
  const reactivateShop = useReactivateShop();
  const removeShop = useRemoveShop();
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [reason, setReason] = useState('');

  if (!shopUid) return null;

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        to="/admin/shops"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-secondary"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        {t('nav.organizations')}
      </Link>

      {isError ? (
        <p className="text-sm text-rose-400">{t('shopDetail.loadError')}</p>
      ) : isLoading || !data ? (
        <PageSkeleton />
      ) : (
        <>
          <PageHeader title={data.shop.name} description={data.shop.slug} />

          <div className="flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
              <StatusPill
                label={t(`status.${data.shop.status}`)}
                tone={STATUS_TONE[data.shop.status]}
              />
            </div>

            {data.shop.rejection_reason && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-400">
                {t('shopDetail.previouslyRejected', { reason: data.shop.rejection_reason })}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium tracking-wide text-text-muted uppercase">
                  {t('shopDetail.owner')}
                </p>
                <p className="mt-1 text-text-secondary">
                  {data.owner?.name ?? t('shopDetail.unknown')}
                </p>
                <p className="text-xs text-text-muted">{data.owner?.phone ?? ''}</p>
              </div>
              <div>
                <p className="text-xs font-medium tracking-wide text-text-muted uppercase">
                  {t('shopDetail.contact')}
                </p>
                <p className="mt-1 text-text-secondary">{data.shop.email ?? '—'}</p>
                <p className="text-xs text-text-muted">
                  {data.shop.phone ?? data.shop.address ?? ''}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium tracking-wide text-text-muted uppercase">
                {t('shopDetail.documents')}
              </p>
              {data.documents.length === 0 ? (
                <p className="text-sm text-text-muted">{t('shopDetail.noDocuments')}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.documents.map((document) => (
                    <li key={document.uid}>
                      <a
                        href={document.file_url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2.5 rounded-lg border border-edge-strong bg-inset px-3.5 py-2.5 text-sm text-text-secondary transition-colors hover:border-indigo-500"
                      >
                        <FileIcon className="h-4 w-4 shrink-0 text-text-faint" />
                        <span className="flex-1 truncate">
                          {DOCUMENT_TYPES.includes(document.type)
                            ? t(`documentTypes.${document.type}`)
                            : document.type}
                        </span>
                        <span className="text-xs text-text-muted">
                          {formatDateTime(document.created_at)}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <p className="mb-2 text-xs font-medium tracking-wide text-text-muted uppercase">
                {t('shopDetail.staff')}
              </p>
              {members.isLoading ? (
                <p className="text-sm text-text-muted">{t('common:loading')}…</p>
              ) : !members.data || members.data.length === 0 ? (
                <p className="text-sm text-text-muted">{t('shopDetail.noStaff')}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {members.data.map((member) => (
                    <StaffRow key={member.user_uid} member={member} />
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-edge-strong pt-5">
              {showRejectForm ? (
                <div className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-text-muted">
                      {t('shopDetail.reason')}
                    </span>
                    <textarea
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      rows={3}
                      maxLength={500}
                      className="w-full rounded-lg border border-edge-strong bg-inset px-3.5 py-2.5 text-sm text-text-primary outline-none focus:border-indigo-500 focus:ring-4 focus:ring-brand-ring"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <Button variant="secondary" size="lg" onClick={() => setShowRejectForm(false)}>
                      {t('common:cancel')}
                    </Button>
                    <Button
                      variant="danger"
                      size="lg"
                      isLoading={rejectShop.isPending}
                      loadingText={t('shopDetail.rejecting')}
                      onClick={() =>
                        rejectShop.mutate(
                          { shopUid, reason: reason.trim() || undefined },
                          { onSuccess: () => setShowRejectForm(false) },
                        )
                      }
                    >
                      {t('shopDetail.confirmReject')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap justify-end gap-2">
                  {(data.shop.status === 'pending' || data.shop.status === 'rejected') && (
                    <Button
                      variant="primary"
                      size="lg"
                      isLoading={approveShop.isPending}
                      loadingText={t('shopDetail.approving')}
                      onClick={() => approveShop.mutate({ shopUid })}
                    >
                      {t('shopDetail.approve')}
                    </Button>
                  )}
                  {data.shop.status === 'pending' && (
                    <Button variant="danger" size="lg" onClick={() => setShowRejectForm(true)}>
                      {t('shopDetail.reject')}
                    </Button>
                  )}
                  {data.shop.status === 'active' && (
                    <Button
                      variant="danger"
                      size="lg"
                      isLoading={suspendShop.isPending}
                      loadingText={t('shopDetail.suspending')}
                      onClick={() => suspendShop.mutate({ shopUid })}
                    >
                      {t('shopDetail.suspend')}
                    </Button>
                  )}
                  {data.shop.status === 'suspended' && (
                    <Button
                      variant="primary"
                      size="lg"
                      isLoading={reactivateShop.isPending}
                      loadingText={t('shopDetail.reactivating')}
                      onClick={() => reactivateShop.mutate({ shopUid })}
                    >
                      {t('shopDetail.reactivate')}
                    </Button>
                  )}
                  {data.shop.status !== 'removed' && (
                    <Button
                      variant="secondary"
                      size="lg"
                      isLoading={removeShop.isPending}
                      loadingText={t('shopDetail.removing')}
                      onClick={() => removeShop.mutate({ shopUid })}
                    >
                      {t('shopDetail.remove')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function StaffRow({ member }: { member: Employee }) {
  const { t } = useTranslation('admin');
  return (
    <li className="flex items-center gap-3 rounded-lg border border-edge-strong bg-inset px-3.5 py-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-elevated text-text-muted">
        <UserIcon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-text-secondary">{member.name}</p>
        <p className="truncate text-xs text-text-muted">{member.phone}</p>
      </div>
      <StatusPill label={t(`common:roles.${member.role}`)} tone={ROLE_TONE[member.role]} />
      <span className="w-20 shrink-0 text-right text-xs text-text-muted">
        {formatCurrency(member.total_sales)}
      </span>
    </li>
  );
}
