import { AuthInput } from '@components/auth/AuthInput';
import { Button } from '@components/ui/Button';
import { LockIcon, PhoneIcon, StoreIcon, UserIcon } from '@components/ui/icons';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';

export interface SignupDetails {
  ownerName: string;
  phone: string;
  password: string;
  confirmPassword: string;
  shopName: string;
}

/**
 * The sign-up half of `AuthCard` — collects the owner + shop fields only.
 * Nothing is submitted here: "Continue" just hands the validated fields to
 * `/signup/documents` via router state, where the owner NID (required) and
 * any optional documents are attached before the single, final
 * `POST /shops/register` call. A page 2 reached without this state (direct
 * visit, refresh) bounces back here — there is nothing to submit yet.
 */
export function SignUpForm() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();

  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [shopName, setShopName] = useState('');

  // Only nag once the visitor has actually typed a confirmation — flagging
  // an empty field as "mismatched" before they've had a chance to fill it
  // in reads as broken, not helpful.
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (passwordsMismatch) return;

    const details: SignupDetails = {
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      password,
      confirmPassword,
      shopName: shopName.trim(),
    };
    void navigate('/signup/documents', { state: details });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          {t('signUp.title')}
        </h1>
        <p className="mt-1 text-sm text-text-muted">{t('signUp.subtitle')}</p>
      </div>

      <AuthInput
        label={t('fields.yourName')}
        icon={<UserIcon />}
        type="text"
        value={ownerName}
        onChange={(event) => setOwnerName(event.target.value)}
        required
        autoComplete="name"
        placeholder={t('placeholders.name')}
      />

      <AuthInput
        label={t('fields.phone')}
        icon={<PhoneIcon />}
        type="tel"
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
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        required
        minLength={8}
        autoComplete="new-password"
        placeholder={t('placeholders.minChars')}
      />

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
        error={passwordsMismatch ? t('passwordsMismatch') : undefined}
      />

      <AuthInput
        label={t('fields.shopName')}
        icon={<StoreIcon />}
        type="text"
        value={shopName}
        onChange={(event) => setShopName(event.target.value)}
        required
        autoComplete="organization"
        placeholder={t('placeholders.shopName')}
      />

      <Button
        type="submit"
        size="lg"
        fullWidth
        className="mt-1 shadow-lg shadow-indigo-500/25 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-indigo-500/30"
      >
        {t('signUp.continue')}
      </Button>

      <p className="text-center text-xs text-text-muted md:hidden">
        {t('signUp.haveAccount')}{' '}
        <Link to="/login" className="font-medium text-indigo-400 hover:text-indigo-300">
          {t('signUp.signIn')}
        </Link>
      </p>
    </form>
  );
}
