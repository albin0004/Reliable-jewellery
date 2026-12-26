export function isFileProtocol(
  protocol: string = typeof window !== 'undefined'
    ? window.location.protocol
    : '',
): boolean {
  return protocol === 'file:';
}

export function shouldUseHashRouter(
  loc: Pick<Location, 'protocol' | 'pathname'> = window.location,
): boolean {
  return (
    isFileProtocol(loc.protocol) ||
    loc.pathname.toLowerCase().includes('/overtime')
  );
}

export function buildEmployeeRecordUrl(
  loc: Pick<Location, 'protocol' | 'origin' | 'href'> & {
    pathname?: string;
  } = window.location,
): string {
  if (
    isFileProtocol(loc.protocol) ||
    (loc.pathname && loc.pathname.toLowerCase().includes('/overtime'))
  ) {
    const baseHref = loc.href.split('#')[0];
    return `${baseHref}#/record`;
  }
  return `${loc.origin}/record`;
}
