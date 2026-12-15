import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Navbar } from '@/components/layout/Navbar';
import { ForestBackground } from '@/components/layout/ForestBackground';
import { Button } from '@/components/ui/button';
import { ShieldAlert, ArrowLeft, Home } from 'lucide-react';

export function Unauthorized() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const handleReturn = () => {
    if (!user) {
      navigate('/auth/login');
    } else if (user.user_type === 'admin') {
      navigate('/admin/dashboard');
    } else {
      navigate('/dashboard');
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-[#06140e] text-zinc-100 overflow-x-hidden selection:bg-emerald-500/30 selection:text-emerald-200">
      <ForestBackground />
      <Navbar />

      <main className="relative z-10 min-h-screen flex flex-col justify-center items-center px-4 py-28 max-w-md mx-auto text-center">
        <div className="w-full rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 p-8 sm:p-10 shadow-2xl shadow-black/80 backdrop-blur-xl flex flex-col items-center">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center mb-4 text-amber-300">
            <ShieldAlert className="w-8 h-8" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-white">
            Access Restricted
          </h1>
          <p className="text-xs sm:text-sm text-emerald-200/70 mt-2 font-light leading-relaxed">
            You do not have the required role permissions to view this resource.
            {user && (
              <span className="block mt-1 text-[11px] font-mono text-zinc-400">
                Logged in as: <span className="uppercase text-emerald-300">{user.user_type}</span>
              </span>
            )}
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-3 w-full mt-8">
            <Button
              onClick={handleReturn}
              className="w-full h-11 rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <ArrowLeft className="w-4 h-4" />
              Return to Your Dashboard
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate('/')}
              className="w-full h-11 rounded-full border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <Home className="w-4 h-4" />
              Home
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}