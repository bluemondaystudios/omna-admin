import logoUrl from '../assets/logo.png';

// The Omnacare logo and wordmark, as on omnacare.co.za.
export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span className={`logo logo-${size}`}>
      <img className="logo-mark" src={logoUrl} alt="" width={size === 'lg' ? 96 : 40} height={size === 'lg' ? 96 : 40} />
      <span className="logo-text">
        <span className="logo-name">Omnacare</span>
        <span className="logo-tag">Administrative</span>
      </span>
    </span>
  );
}
