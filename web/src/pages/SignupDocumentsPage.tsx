import { type RegisterShopPayload, type ShopDocumentType, useRegisterShop } from '@api/shops';
import { type SignupDetails } from '@components/auth/SignUpForm';
import { SplitAuthCard } from '@components/auth/SplitAuthCard';
import { Button } from '@components/ui/Button';
import { ArrowLeftIcon, CheckIcon, FileIcon, ShieldIcon } from '@components/ui/icons';
import { startSession } from '@lib/session';
import { useIsAuthenticated } from '@stores/auth';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';

interface DocumentField {
  key: 'ownerNid' | 'tradeLicense' | 'tinCertificate' | 'otherDocument';
  type: ShopDocumentType;
  required?: boolean;
}

const DOCUMENT_FIELDS: DocumentField[] = [
  {
    key: 'ownerNid',
    type: 'owner_nid',
    required: true,
  },
  {
    key: 'tradeLicense',
    type: 'trade_license',
  },
  {
    key: 'tinCertificate',
    type: 'tin_certificate',
  },
  {
    key: 'otherDocument',
    type: 'other',
  },
];

/**
 * Step 2 of signup: attach the owner NID (required) and any optional
 * supporting documents, then fire the single `POST /shops/register` that
 * actually creates the account — step 1 never calls the API, it only
 * collects fields and hands them here via router state. A visit with no
 * state (refresh, direct link, back button after submit) bounces to
 * `/signup`: there is nothing to submit without the fields from step 1.
 */
export function SignupDocumentsPage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const location = useLocation();
  const isAuthenticated = useIsAuthenticated();
  const details = location.state as SignupDetails | null;

  const registerShop = useRegisterShop();
  const [files, setFiles] = useState<Partial<Record<DocumentField['key'], File>>>({});
  const [shopLogo, setShopLogo] = useState<File | undefined>(undefined);

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;
  if (!details) return <Navigate to="/signup" replace />;

  const canSubmit = Boolean(files.ownerNid);

  const handleSubmit = () => {
    if (!files.ownerNid) return;

    const payload: RegisterShopPayload = {
      owner_name: details.ownerName,
      phone: details.phone,
      password: details.password,
      confirm_password: details.confirmPassword,
      shop_name: details.shopName,
      shopLogo,
      ownerNid: files.ownerNid,
      tradeLicense: files.tradeLicense,
      tinCertificate: files.tinCertificate,
      otherDocument: files.otherDocument,
    };
    registerShop.mutate(payload, {
      onSuccess: (response) => {
        const data = response.data;
        if (!data) return;
        startSession(data.user.name, data.tokens, data.shop.uid, data.user.is_superuser);
        void navigate('/dashboard', { replace: true });
      },
    });
  };

  return (
    <SplitAuthCard
      panelTitle={t('documents.panelTitle')}
      panelBody={t('documents.panelBody')}
      panelIcon={<ShieldIcon className="h-6 w-6" />}
    >
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          {t('documents.title')}
        </h1>
        <p className="mt-1 text-sm text-text-muted">{t('documents.subtitle')}</p>
      </div>

      <div className="mt-5 flex flex-col gap-3">
        <DocumentRow
          label={t('documents.shopLogo')}
          description={t('documents.shopLogoDesc')}
          file={shopLogo}
          onSelect={setShopLogo}
          accept=".jpg,.jpeg,.png,.webp"
        />
        {DOCUMENT_FIELDS.map(({ key, required }) => (
          <DocumentRow
            key={key}
            label={t(`documents.${key}`)}
            description={t(`documents.${key}Desc`)}
            required={required}
            file={files[key]}
            onSelect={(file) => setFiles((prev) => ({ ...prev, [key]: file }))}
          />
        ))}
      </div>

      <Button
        type="button"
        size="lg"
        fullWidth
        disabled={!canSubmit}
        isLoading={registerShop.isPending}
        loadingText={t('documents.creating')}
        onClick={handleSubmit}
        className="mt-5 shadow-lg shadow-indigo-500/25 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-indigo-500/30"
      >
        {t('documents.create')}
      </Button>
      {!canSubmit && (
        <p className="mt-2 text-center text-xs text-text-muted">{t('documents.attachNid')}</p>
      )}

      <button
        type="button"
        onClick={() => void navigate('/signup', { state: details })}
        className="mt-4 flex w-full items-center justify-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary"
      >
        <ArrowLeftIcon className="h-3.5 w-3.5" />
        {t('documents.back')}
      </button>
    </SplitAuthCard>
  );
}

function DocumentRow({
  label,
  description,
  required,
  file,
  onSelect,
  accept = '.pdf,.jpg,.jpeg,.png,.webp',
}: {
  label: string;
  description: string;
  required?: boolean;
  file: File | undefined;
  onSelect: (file: File | undefined) => void;
  accept?: string;
}) {
  const { t } = useTranslation('auth');
  return (
    <label
      className={`group flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3.5 transition-colors ${
        file
          ? 'border-emerald-500/40 bg-emerald-500/5'
          : 'border-edge-strong bg-inset hover:border-brand-ring'
      }`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
          file
            ? 'bg-emerald-500/15 text-emerald-400'
            : 'bg-elevated text-text-muted group-hover:text-text-secondary'
        }`}
      >
        {file ? <CheckIcon className="h-5 w-5" /> : <FileIcon className="h-5 w-5" />}
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="text-sm font-medium text-text-secondary">{label}</span>
          {required && (
            <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-rose-400 uppercase">
              {t('documents.required')}
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-xs text-text-muted">
          {file ? file.name : description}
        </span>
      </span>

      {file ? (
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            onSelect(undefined);
          }}
          className="shrink-0 text-xs font-medium text-text-muted hover:text-rose-400"
        >
          {t('documents.remove')}
        </button>
      ) : (
        <span className="shrink-0 text-xs font-medium text-indigo-400 group-hover:text-indigo-300">
          {t('documents.chooseFile')}
        </span>
      )}

      <input
        type="file"
        accept={accept}
        onChange={(event) => onSelect(event.target.files?.[0])}
        className="hidden"
      />
    </label>
  );
}
