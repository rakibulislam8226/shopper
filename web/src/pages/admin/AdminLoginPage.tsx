import { useLogin } from '@api/auth';
import { AuthInput } from '@components/auth/AuthInput';
import { AuthShell } from '@components/auth/AuthShell';
import { Button } from '@components/ui/Button';
import { LockIcon, PhoneIcon } from '@components/ui/icons';
import { startSession } from '@lib/session';
import { useAuthStore, useIsAuthenticated } from '@stores/auth';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';

export function AdminLoginPage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const isAuthenticated = useIsAuthenticated();
  const isSuperuser = useAuthStore((state) => state.isSuperuser);
  const login = useLogin();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  if (isAuthenticated) return <Navigate to={isSuperuser ? '/admin' : '/dashboard'} replace />;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate(
      { phone: phone.trim(), password, admin: true },
      {
        onSuccess: (response) => {
          const data = response.data;
          if (!data) return;

          startSession(data.user.name, data.tokens, data.user.active_shop?.uid, true);
          void navigate('/admin', { replace: true });
        },
      },
    );
  };

  return (
    <AuthShell title={t('admin.title')} subtitle={t('admin.subtitle')}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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

        <Button
          type="submit"
          size="lg"
          fullWidth
          isLoading={login.isPending}
          loadingText={t('signIn.submitting')}
        >
          {t('signIn.submit')}
        </Button>
      </form>
    </AuthShell>
  );
}
