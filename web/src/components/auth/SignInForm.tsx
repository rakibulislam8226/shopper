import { useLogin } from '@api/auth';
import { AuthInput } from '@components/auth/AuthInput';
import { Button } from '@components/ui/Button';
import { LockIcon, PhoneIcon } from '@components/ui/icons';
import { isSafeRedirect } from '@lib/session';
import { startSession } from '@lib/session';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

/** The sign-in half of `AuthCard`. */
export function SignInForm() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const login = useLogin();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const next = searchParams.get('next');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate(
      { phone: phone.trim(), password },
      {
        onSuccess: (response) => {
          const data = response.data;
          if (!data) return;

          startSession(data.user.name, data.tokens, data.user.active_shop?.uid, false);
          void navigate(isSafeRedirect(next) ? next : '/dashboard', { replace: true });
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          {t('signIn.title')}
        </h1>
        <p className="mt-1 text-sm text-text-muted">{t('signIn.subtitle')}</p>
      </div>

      <AuthInput
        label={t('fields.phone')}
        icon={<PhoneIcon />}
        type="tel"
        name="phone"
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        required
        autoComplete="tel"
        placeholder={t('placeholders.phone')}
      />

      <div>
        <AuthInput
          label={t('fields.password')}
          icon={<LockIcon />}
          type="password"
          name="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          autoComplete="current-password"
          placeholder="••••••••"
        />
        <Link
          to="/forgot-password"
          className="mt-1.5 inline-block text-xs font-medium text-text-muted hover:text-indigo-400"
        >
          {t('signIn.forgot')}
        </Link>
      </div>

      <Button
        type="submit"
        size="lg"
        fullWidth
        isLoading={login.isPending}
        loadingText={t('signIn.submitting')}
        className="mt-1 shadow-lg shadow-indigo-500/25 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-indigo-500/30"
      >
        {t('signIn.submit')}
      </Button>

      <p className="text-center text-xs text-text-muted md:hidden">
        {t('signIn.noShop')}{' '}
        <Link to="/signup" className="font-medium text-indigo-400 hover:text-indigo-300">
          {t('signIn.createOne')}
        </Link>
      </p>
    </form>
  );
}
