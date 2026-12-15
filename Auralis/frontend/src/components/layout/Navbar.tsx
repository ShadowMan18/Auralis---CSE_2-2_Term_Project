import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import {
  AudioWaveform,
  Menu,
  X,
  LogOut,
  ShieldCheck
} from 'lucide-react';
// Place your logo file at: src/assets/logo.png (matches the existing
// "@/assets/..." alias already used for forestVideo in Home.tsx)
import logoImage from '@/assets/logo.png';

interface NavbarProps {
  // "transparent" (default): floats with no background on top of the hero video,
  // transitioning to an opaque cutoff bar on scroll or on dashboard pages.
  // "solid": always solid bar.
  variant?: 'transparent' | 'solid';
}

export function Navbar({ variant = 'transparent' }: NavbarProps) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  const isHome = location.pathname === '/' || location.pathname === '/home';

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 15);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const isActive = (path: string) => location.pathname === path;
  const isSolid = variant === 'solid';
  const dashboardPath = user?.user_type === 'admin' ? '/admin/dashboard' : '/dashboard';
  const isDashboardActive = user?.user_type === 'admin'
    ? (isActive('/admin/dashboard') || isActive('/admin'))
    : isActive('/dashboard');

  // Solid dark background cuts off content behind the navbar
  const shouldHaveBackground = !isHome || isScrolled || isSolid;

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 px-4 sm:px-8 transition-all duration-200 ${
        shouldHaveBackground
          ? 'bg-[#06140e] border-b border-emerald-500/15 shadow-xl shadow-black/50 py-4 sm:py-5'
          : 'bg-transparent border-b border-transparent pt-6 pb-4'
      }`}
    >
      <nav className="max-w-7xl mx-auto flex items-center justify-between">
        {/* Brand Logo */}
        <Link to="/" className="flex items-center gap-3 focus:outline-none">
          <img src={logoImage} alt="Auralis" className="w-9 h-9 object-contain" />
          <span className="text-xl font-bold tracking-tight text-white font-['Space_Grotesk']">
            Auralis
          </span>
        </Link>

        {/* Desktop Navigation Links — plain text, no pill/box behind them */}
        <div className="hidden md:flex items-center gap-8">
          <Link
            to="/"
            className={`text-sm font-medium transition-colors duration-200 ${
              isActive('/') || isActive('/home')
                ? 'text-emerald-300'
                : 'text-zinc-200 hover:text-white'
            }`}
          >
            Home
          </Link>
          <Link
            to="/learn-more"
            className={`text-sm font-medium transition-colors duration-200 ${
              isActive('/learn-more')
                ? 'text-emerald-300'
                : 'text-zinc-200 hover:text-white'
            }`}
          >
            Learn More
          </Link>
          {user && (
            <Link
              to={dashboardPath}
              className={`text-sm font-medium transition-colors duration-200 ${
                isDashboardActive
                  ? 'text-emerald-300'
                  : 'text-zinc-200 hover:text-white'
              }`}
            >
              {user.user_type === 'admin' ? 'Admin Console' : 'Dashboard'}
            </Link>
          )}
        </div>

        {/* Right side: text buttons + solid pill button */}
        <div className="hidden md:flex items-center gap-6">
          {user ? (
            <>
              <button
                onClick={() => navigate('/auth/logout')}
                className="text-sm font-medium text-zinc-200 hover:text-white transition-colors cursor-pointer"
              >
                Sign Out
              </button>
              <Button
                size="sm"
                onClick={() => navigate(dashboardPath)}
                className="rounded-full px-6 py-5 bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold cursor-pointer"
              >
                {user.user_type === 'admin' ? 'Admin Portal' : 'Analyze Audio'}
              </Button>
            </>
          ) : (
            <>
              <button
                onClick={() => navigate('/auth/login')}
                className="text-sm font-medium text-zinc-200 hover:text-white transition-colors cursor-pointer"
              >
                Sign In
              </button>
              <Button
                size="sm"
                onClick={() => navigate('/auth/signup')}
                className="rounded-full px-6 py-5 bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold cursor-pointer"
              >
                Get Started
              </Button>
            </>
          )}
        </div>

        {/* Mobile Hamburger Toggle */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="md:hidden p-2 rounded-lg text-white hover:bg-white/10 focus:outline-none cursor-pointer"
          aria-label="Toggle navigation menu"
        >
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </nav>

      {/* Subtle fade cutoff directly below the navbar */}
      {shouldHaveBackground && (
        <div className="absolute top-full left-0 right-0 h-4 bg-gradient-to-b from-[#06140e] to-transparent pointer-events-none" />
      )}

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden mt-3 max-w-7xl mx-auto rounded-2xl bg-[#091f16] border border-emerald-500/20 p-5 flex flex-col gap-3 shadow-2xl animate-in fade-in slide-in-from-top-3">
          <Link
            to="/"
            onClick={() => setMobileMenuOpen(false)}
            className="px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-white/5"
          >
            Home
          </Link>
          <Link
            to="/learn-more"
            onClick={() => setMobileMenuOpen(false)}
            className="px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-white/5"
          >
            Learn More
          </Link>
          {user && (
            <Link
              to={dashboardPath}
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-white/5"
            >
              {user.user_type === 'admin' ? 'Admin Console' : 'Dashboard'}
            </Link>
          )}

          <div className="border-t border-white/10 pt-3 mt-1 flex flex-col gap-2">
            {user ? (
              <>
                <Button
                  size="sm"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate(dashboardPath);
                  }}
                  className="w-full rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold cursor-pointer"
                >
                  {user.user_type === 'admin' ? (
                    <>
                      <ShieldCheck className="w-4 h-4 mr-1.5" />
                      Admin Portal
                    </>
                  ) : (
                    <>
                      <AudioWaveform className="w-4 h-4 mr-1.5" />
                      Analyze Audio
                    </>
                  )}
                </Button>
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate('/auth/logout');
                  }}
                  className="w-full text-center py-2 text-sm text-red-300 hover:text-red-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate('/auth/signup');
                  }}
                  className="w-full rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold cursor-pointer"
                >
                  Get Started
                </Button>
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate('/auth/login');
                  }}
                  className="w-full text-center py-2 text-sm text-zinc-200 hover:text-white cursor-pointer"
                >
                  Sign In
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}