import { useEffect, useState } from 'react';
import { getAvatarColorClass } from '../lib/avatars';
import { useEmployeePhoto } from '../lib/photoCache';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

interface EmployeeAvatarProps {
  initials: string;
  seed: string;
  size?: AvatarSize;
  employeeId?: string;
  hasPhoto?: boolean;
  photoUpdatedAt?: number;
  photoUrl?: string | null;
  alt?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
  '2xl': 'h-[92px] w-[92px] text-2xl sm:h-24 sm:w-24',
};

export function EmployeeAvatar({
  initials,
  seed,
  size = 'md',
  employeeId,
  hasPhoto,
  photoUpdatedAt,
  photoUrl,
  alt,
}: EmployeeAvatarProps) {
  const cachedPhotoUrl = useEmployeePhoto(
    photoUrl !== undefined ? undefined : employeeId,
    hasPhoto,
    photoUpdatedAt,
  );
  const resolvedUrl = photoUrl !== undefined ? photoUrl : cachedPhotoUrl;
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [resolvedUrl]);

  if (resolvedUrl && !imgError) {
    return (
      <span
        className={`inline-flex shrink-0 overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/80 ${SIZE_CLASSES[size]}`}
      >
        <img
          src={resolvedUrl}
          alt={alt ?? ''}
          onError={() => setImgError(true)}
          className="h-full w-full object-cover object-center select-none"
          style={{ objectFit: 'cover', objectPosition: 'center' }}
        />
      </span>
    );
  }

  const colorClass = getAvatarColorClass(seed);
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight select-none ${SIZE_CLASSES[size]} ${colorClass}`}
    >
      {initials}
    </span>
  );
}
