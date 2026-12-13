import { useShopDetail, useUpdateShop, useUploadShopLogo } from '@api/shops';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Button } from '@components/ui/Button';
import { ImageIcon } from '@components/ui/icons';
import { PageSkeleton } from '@components/ui/Skeleton';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { useAuthStore } from '@stores/auth';
import { type FormEvent, useRef, useState } from 'react';

const STATUS_COPY: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: 'Active', tone: 'positive' },
  pending: { label: 'Pending review', tone: 'neutral' },
  suspended: { label: 'Suspended', tone: 'negative' },
  rejected: { label: 'Rejected', tone: 'negative' },
  removed: { label: 'Removed', tone: 'negative' },
};

export function ShopProfilePage() {
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Shop profile" description="Name, contact details, and address." />
      {activeShopUid ? (
        <ShopProfileForm shopUid={activeShopUid} />
      ) : (
        <EmptySection
          title="No active shop"
          description="Select a shop from the switcher to manage its profile."
        />
      )}
    </div>
  );
}

function ShopProfileForm({ shopUid }: { shopUid: string }) {
  const { data, isLoading, isError } = useShopDetail(shopUid);
  const updateShop = useUpdateShop();
  const uploadLogo = useUploadShopLogo();
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [hydrated, setHydrated] = useState(false);

  // Hydrate the form once, the first time data arrives — an uncontrolled
  // refetch (e.g. after saving) must not stomp on what the owner is typing.
  if (data && !hydrated) {
    setName(data.shop.name);
    setEmail(data.shop.email ?? '');
    setPhone(data.shop.phone ?? '');
    setAddress(data.shop.address ?? '');
    setHydrated(true);
  }

  if (isLoading) {
    return <PageSkeleton />;
  }

  if (isError || !data) {
    return <p className="text-sm text-rose-400">Unable to load this shop's profile.</p>;
  }

  const status = STATUS_COPY[data.shop.status] ?? { label: data.shop.status, tone: 'neutral' };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateShop.mutate({
      shopUid,
      name,
      // Empty fields go as null, so a saved value can be cleared.
      email: email.trim() || null,
      phone: phone.trim() || null,
      address: address.trim() || null,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-2xl border border-edge-strong bg-card p-6"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs text-text-muted">Approval status</span>
        <StatusPill label={status.label} tone={status.tone} />
      </div>

      <div className="flex items-center gap-4">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-edge-strong bg-inset text-text-muted">
          {data.shop.logo ? (
            <img src={data.shop.logo} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImageIcon className="h-6 w-6" />
          )}
        </span>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-text-muted">Logo</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={uploadLogo.isPending}
            loadingText="Uploading…"
            onClick={() => logoInputRef.current?.click()}
            className="self-start"
          >
            {data.shop.logo ? 'Replace logo' : 'Upload logo'}
          </Button>
        </div>
        <input
          ref={logoInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) uploadLogo.mutate({ shopUid, file });
            event.target.value = '';
          }}
        />
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-text-muted">Shop name</span>
        <input
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          className="rounded-lg border border-edge-strong bg-inset px-3 py-2 text-sm text-text-primary outline-none transition-colors focus:border-indigo-500 focus:ring-4 focus:ring-brand-ring"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-text-muted">Email</span>
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="shop@example.com"
          className="rounded-lg border border-edge-strong bg-inset px-3 py-2 text-sm text-text-primary outline-none transition-colors placeholder:text-text-faint focus:border-indigo-500 focus:ring-4 focus:ring-brand-ring"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-text-muted">Phone</span>
        <input
          type="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="01XXXXXXXXX"
          className="rounded-lg border border-edge-strong bg-inset px-3 py-2 text-sm text-text-primary outline-none transition-colors placeholder:text-text-faint focus:border-indigo-500 focus:ring-4 focus:ring-brand-ring"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-text-muted">Address</span>
        <input
          type="text"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="123 Market St"
          className="rounded-lg border border-edge-strong bg-inset px-3 py-2 text-sm text-text-primary outline-none transition-colors placeholder:text-text-faint focus:border-indigo-500 focus:ring-4 focus:ring-brand-ring"
        />
      </label>

      <Button
        type="submit"
        size="md"
        isLoading={updateShop.isPending}
        loadingText="Saving…"
        className="self-start"
      >
        Save changes
      </Button>
    </form>
  );
}
