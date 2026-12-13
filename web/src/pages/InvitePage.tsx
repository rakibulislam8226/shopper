import { useAcceptInvite, useInvitePreview } from '@api/invites';
import { AuthInput } from '@components/auth/AuthInput';
import { SplitAuthCard } from '@components/auth/SplitAuthCard';
import { Button } from '@components/ui/Button';
import { LockIcon, WarningIcon } from '@components/ui/icons';
import { toFieldErrors } from '@lib/apiErrors';
import { formatDateTime } from '@lib/format';
import { startSession } from '@lib/session';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';

import signupShopImage from '@/assets/signup-shop.jpeg';

const ROLE_KEY = { manager: 'invite.roleManager', salesman: 'invite.roleSalesman' } as const;

const BUTTON_GLOW =
  'mt-1 shadow-lg shadow-indigo-500/25 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-indigo-500/30';

/**
 * Landing page for a staff invite link (`/invite/:token`). A new person
 * chooses their own password; someone whose phone already has an account
 * confirms it with their current password instead. Either way they end up a
 * member of the shop and signed in.
 */
export function InvitePage() {
  const { t } = useTranslation('auth');
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();

  const preview = useInvitePreview(token);
  const accept = useAcceptInvite();
  const fieldErrors = toFieldErrors(accept.error);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const invite = preview.data;
  const isNewAccount = invite ? !invite.has_account : true;
  const passwordsMismatch =
    isNewAccount && confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || passwordsMismatch) return;
    accept.mutate(
      {
        token,
        password,
        confirm_password: isNewAccount ? confirmPassword : undefined,
      },
      {
        onSuccess: (response) => {
          const data = response.data;
          if (!data) return;
          startSession(
            data.user.name,
            data.tokens,
            data.user.active_shop?.uid ?? null,
            data.user.is_superuser,
          );
          void navigate('/dashboard', { replace: true });
        },
      },
    );
  };

  return (
    <SplitAuthCard
      panelTitle={
        invite
          ? t('invite.panelTitleJoin', { shop: invite.shop_name })
          : t('invite.panelTitleDefault')
      }
      panelBody={
        invite
          ? t('invite.panelBodyJoin', { inviter: invite.invited_by })
          : t('invite.panelBodyDefault')
      }
      panelImage={signupShopImage}
    >
      {preview.isLoading ? (
        <p className="text-sm text-text-muted">{t('invite.checking')}</p>
      ) : !invite ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <WarningIcon className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-text-primary">
              {t('invite.invalidTitle')}
            </h1>
            <p className="mt-1 text-sm text-text-muted">
              {preview.error?.message ?? t('invite.invalidBody')}
            </p>
          </div>
          <Link to="/login" className="text-sm font-medium text-indigo-400 hover:text-indigo-300">
            {t('invite.goToSignIn')}
          </Link>
        </div>
      ) : (
        <>
          <div className="mb-1">
            <h1 className="text-xl font-semibold tracking-tight text-text-primary">
              {isNewAccount ? t('invite.createAccount') : t('invite.confirmAccount')}
            </h1>
            <p className="mt-1 text-sm text-text-muted">
              {isNewAccount ? t('invite.newSubtitle') : t('invite.existingSubtitle')}
            </p>
          </div>

          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-edge-strong bg-inset px-4 py-3 text-sm">
            <dt className="text-text-muted">{t('invite.name')}</dt>
            <dd className="text-text-secondary">{invite.name}</dd>
            <dt className="text-text-muted">{t('invite.phone')}</dt>
            <dd className="text-text-secondary">{invite.phone}</dd>
            <dt className="text-text-muted">{t('invite.role')}</dt>
            <dd className="text-text-secondary">{t(ROLE_KEY[invite.role])}</dd>
            <dt className="text-text-muted">{t('invite.expires')}</dt>
            <dd className="text-text-secondary">{formatDateTime(invite.expires_at)}</dd>
          </dl>

          <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
            <AuthInput
              label={isNewAccount ? t('fields.password') : t('fields.currentPassword')}
              icon={<LockIcon />}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={isNewAccount ? 8 : undefined}
              autoComplete={isNewAccount ? 'new-password' : 'current-password'}
              autoFocus
              placeholder={isNewAccount ? t('placeholders.minChars') : undefined}
              error={fieldErrors.password}
            />
            {isNewAccount && (
              <AuthInput
                label={t('fields.confirmPassword')}
                icon={<LockIcon />}
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder={t('placeholders.typeAgain')}
                error={passwordsMismatch ? t('passwordsMismatch') : fieldErrors.confirm_password}
              />
            )}
            <Button
              type="submit"
              size="lg"
              fullWidth
              isLoading={accept.isPending}
              loadingText={t('invite.joining')}
              className={BUTTON_GLOW}
            >
              {t('invite.join', { shop: invite.shop_name })}
            </Button>
            {!isNewAccount && (
              <Link
                to="/forgot-password"
                className="text-center text-xs font-medium text-text-muted hover:text-indigo-400"
              >
                {t('invite.forgot')}
              </Link>
            )}
          </form>
        </>
      )}
    </SplitAuthCard>
  );
}
