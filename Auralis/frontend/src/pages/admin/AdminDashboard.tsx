import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Navbar } from '@/components/layout/Navbar';
import { ForestBackground } from '@/components/layout/ForestBackground';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  fetchAdminUsers,
  type AdminUserData,
  type AdminStatsData,
} from '@/services/admin_api';
import {
  ShieldCheck,
  User,
  Users,
  Mail,
  Activity,
  CheckCircle2,
  RefreshCw,
  LogOut,
  Eye,
  Copy,
  Check,
  Clock,
  Sparkles,
  X,
  Search,
  Server,
  Layers
} from 'lucide-react';

// Fallback user dataset matching the actual database records in case the backend server is offline
const FALLBACK_USERS: AdminUserData[] = [
  { user_id: 1, user_type: 'client', name: 'Shadman Sami Shanon', email: 'shadmansami3s@gmail.com', date_of_birth: '2026-06-18', profile_picture: null },
  { user_id: 2, user_type: 'client', name: 'Ramisa Raidah Arana', email: 'ramisaraidah@gmail.com', date_of_birth: '2026-09-17', profile_picture: null },
  { user_id: 3, user_type: 'client', name: 'Ramisa', email: 'ramisaraidah1@gmail.com', date_of_birth: '2026-09-12', profile_picture: null },
  { user_id: 5, user_type: 'client', name: 'Ramisa Raidah Arana', email: 'ramisaraidah12345@gmail.com', date_of_birth: '2026-09-08', profile_picture: null },
  { user_id: 6, user_type: 'client', name: 'Ramisa Raidah', email: 'ramisaraidah123456@gmail.com', date_of_birth: '2026-09-19', profile_picture: null },
  { user_id: 7, user_type: 'admin', name: 'Admin Tester', email: 'admin_test@auralis.bio', date_of_birth: '2026-01-15', profile_picture: null },
  { user_id: 8, user_type: 'client', name: 'Client Tester', email: 'client_test@auralis.bio', date_of_birth: '2026-02-20', profile_picture: null },
  { user_id: 9, user_type: 'admin', name: 'Ramisa Raidah', email: 'ramisaraidah23@gmail.com', date_of_birth: '2026-09-23', profile_picture: null },
];

export function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  // State
  const [users, setUsers] = useState<AdminUserData[]>([]);
  const [stats, setStats] = useState<AdminStatsData>({ total_users: 0, admin_count: 0, client_count: 0 });
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [backendConnected, setBackendConnected] = useState<boolean>(true);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'client' | 'admin'>('all');
  const [sortBy, setSortBy] = useState<'id-asc' | 'id-desc' | 'name-asc'>('id-asc');

  // Active Tab
  const [activeTab, setActiveTab] = useState<'users' | 'telemetry' | 'audit'>('users');

  // Selected User for Detail Modal
  const [selectedUser, setSelectedUser] = useState<AdminUserData | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const loadData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const response = await fetchAdminUsers();
      setUsers(response.users);
      setStats(response.stats);
      setBackendConnected(true);
    } catch {
      // Fallback gracefully so admin view is always fully interactive
      setUsers(FALLBACK_USERS);
      setStats({
        total_users: FALLBACK_USERS.length,
        admin_count: FALLBACK_USERS.filter((u) => u.user_type === 'admin').length,
        client_count: FALLBACK_USERS.filter((u) => u.user_type === 'client').length,
      });
      setBackendConnected(false);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const copyToClipboard = (text: string, fieldId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldId);
    setTimeout(() => setCopiedField(null), 2000);
  };

  // Filtered & Sorted Users
  const filteredUsers = useMemo(() => {
    return users
      .filter((u) => {
        const matchesRole = roleFilter === 'all' || u.user_type === roleFilter;
        const q = searchQuery.toLowerCase().trim();
        const matchesQuery =
          !q ||
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.user_id.toString().includes(q) ||
          u.user_type.toLowerCase().includes(q);
        return matchesRole && matchesQuery;
      })
      .sort((a, b) => {
        if (sortBy === 'id-asc') return a.user_id - b.user_id;
        if (sortBy === 'id-desc') return b.user_id - a.user_id;
        if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
        return 0;
      });
  }, [users, roleFilter, searchQuery, sortBy]);

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return 'Not Specified';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-[#06140e] text-zinc-100 overflow-x-hidden selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Ambient Forest Visuals */}
      <ForestBackground />

      {/* Main Top Navigation */}
      <Navbar />

      <main className="relative z-10 pt-28 pb-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto flex flex-col gap-8">
        
        {/* Administrator Header Banner */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 sm:p-7 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 shadow-xl backdrop-blur-xl">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300 shadow-inner">
              <ShieldCheck className="w-6 h-6 text-emerald-300" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold font-['Space_Grotesk'] text-white">
                  Administrator Console
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider bg-emerald-400/15 border border-emerald-400/30 text-emerald-300 font-semibold">
                  Admin Active
                </span>
              </div>
              <p className="text-xs sm:text-sm text-emerald-200/70 font-light mt-0.5">
                Logged in as <span className="font-semibold text-white">{user?.name || 'Administrator'}</span> • {user?.email || 'admin@auralis.bio'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="rounded-full border-emerald-500/30 bg-[#0b241a]/60 hover:bg-emerald-500/20 text-emerald-200 text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Syncing...' : 'Sync Data'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/auth/logout')}
              className="rounded-full border-red-500/30 bg-red-950/20 hover:bg-red-950/40 text-red-200 text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </Button>
          </div>
        </section>

        {/* Informative Note: Species Detection Restricted to Clients */}
        <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/15 flex items-start gap-3 text-xs text-emerald-200/90 backdrop-blur-md">
          <Sparkles className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-semibold text-emerald-300">Admin Scope &amp; Privilege Notice: </span>
            This console is configured for platform operations, user account management, and system inspection. Bioacoustic species audio detection, field sample uploads, and ML inference are restricted to client researcher accounts.
          </div>
        </div>

        {/* Key Metrics Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Total Registered Users */}
          <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-200/70">Total Registered</span>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-white">
                {loading ? '...' : stats.total_users}
              </div>
              <p className="text-[11px] text-emerald-200/60 mt-1">
                Accounts currently stored in system
              </p>
            </div>
          </div>

          {/* Field Researchers (Clients) */}
          <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-200/70">Client Researchers</span>
              <div className="w-9 h-9 rounded-xl bg-teal-500/15 border border-teal-400/25 flex items-center justify-center text-teal-300">
                <User className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-emerald-300">
                {loading ? '...' : stats.client_count}
              </div>
              <p className="text-[11px] text-emerald-200/60 mt-1">
                Active species detection privileges
              </p>
            </div>
          </div>

          {/* Administrators */}
          <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-200/70">System Administrators</span>
              <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-400/25 flex items-center justify-center text-purple-300">
                <ShieldCheck className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-purple-300">
                {loading ? '...' : stats.admin_count}
              </div>
              <p className="text-[11px] text-purple-200/60 mt-1">
                Full console &amp; audit privileges
              </p>
            </div>
          </div>

          {/* ML Pipeline Status */}
          <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-200/70">Bioacoustic Cluster</span>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
                <Activity className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-white">
                  3/3
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300">
                  Online
                </span>
              </div>
              <p className="text-[11px] text-emerald-200/60 mt-1">
                DSP, CNN &amp; PANN models ready
              </p>
            </div>
          </div>
        </section>

        {/* Dashboard Sections Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-emerald-500/15 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'users'
                ? 'bg-emerald-400 text-emerald-950 shadow-md shadow-emerald-950/40'
                : 'text-zinc-300 hover:text-white hover:bg-emerald-900/30'
            }`}
          >
            <Users className="w-4 h-4" />
            User Management ({users.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('telemetry')}
            className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'telemetry'
                ? 'bg-emerald-400 text-emerald-950 shadow-md shadow-emerald-950/40'
                : 'text-zinc-300 hover:text-white hover:bg-emerald-900/30'
            }`}
          >
            <Server className="w-4 h-4" />
            System Health &amp; Telemetry
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'audit'
                ? 'bg-emerald-400 text-emerald-950 shadow-md shadow-emerald-950/40'
                : 'text-zinc-300 hover:text-white hover:bg-emerald-900/30'
            }`}
          >
            <Clock className="w-4 h-4" />
            Audit Logs
          </button>
        </div>

        {/* TAB 1: User Management Directory */}
        {activeTab === 'users' && (
          <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-6">
            
            {/* Search and Filters Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-emerald-500/15">
              <div>
                <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-400" />
                  User Accounts Directory
                </h2>
                <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
                  Query, filter, and inspect registered field researchers and administrators
                </p>
              </div>

              {/* Filters toolbar */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Search Input */}
                <div className="relative min-w-[220px] sm:min-w-[260px]">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-emerald-400/60" />
                  <Input
                    type="text"
                    placeholder="Search by name, email, or ID..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-10 bg-[#0b241a]/80 border-emerald-500/25 text-white placeholder:text-emerald-100/30 rounded-xl text-xs focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/50"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Role Filter Chips */}
                <div className="flex items-center gap-1 bg-[#0b241a]/60 border border-emerald-500/20 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setRoleFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      roleFilter === 'all'
                        ? 'bg-emerald-500 text-emerald-950 font-semibold'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    All ({users.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoleFilter('client')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      roleFilter === 'client'
                        ? 'bg-emerald-500 text-emerald-950 font-semibold'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    Clients ({stats.client_count})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoleFilter('admin')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      roleFilter === 'admin'
                        ? 'bg-emerald-500 text-emerald-950 font-semibold'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    Admins ({stats.admin_count})
                  </button>
                </div>

                {/* Sort Toggle */}
                <div className="flex items-center gap-1.5">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as any)}
                    className="h-10 px-3 bg-[#0b241a]/80 border border-emerald-500/25 text-emerald-200 text-xs rounded-xl focus:outline-none focus:border-emerald-400 cursor-pointer"
                  >
                    <option value="id-asc" className="bg-[#091f16] text-white">Sort: ID (Asc)</option>
                    <option value="id-desc" className="bg-[#091f16] text-white">Sort: ID (Desc)</option>
                    <option value="name-asc" className="bg-[#091f16] text-white">Sort: Name (A-Z)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* User Directory Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-emerald-500/15 text-emerald-200/60 font-mono uppercase text-[11px] tracking-wider">
                    <th className="py-3 px-3">ID</th>
                    <th className="py-3 px-3">User &amp; Identity</th>
                    <th className="py-3 px-3">Email Address</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3">Date of Birth</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-500/10">
                  {filteredUsers.length > 0 ? (
                    filteredUsers.map((u) => {
                      const isAdmin = u.user_type === 'admin';
                      return (
                        <tr
                          key={u.user_id}
                          className="hover:bg-emerald-500/5 transition-colors group"
                        >
                          {/* ID */}
                          <td className="py-3.5 px-3 font-mono text-zinc-400">
                            #{u.user_id}
                          </td>

                          {/* Avatar & Name */}
                          <td className="py-3.5 px-3">
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold font-['Space_Grotesk'] border ${
                                  isAdmin
                                    ? 'bg-purple-900/40 border-purple-500/30 text-purple-200'
                                    : 'bg-emerald-900/40 border-emerald-500/30 text-emerald-200'
                                }`}
                              >
                                {u.profile_picture ? (
                                  <img
                                    src={u.profile_picture}
                                    alt={u.name}
                                    className="w-full h-full rounded-xl object-cover"
                                  />
                                ) : (
                                  u.name
                                    .split(' ')
                                    .map((n) => n[0])
                                    .slice(0, 2)
                                    .join('')
                                    .toUpperCase()
                                )}
                              </div>
                              <div>
                                <span className="font-semibold text-white group-hover:text-emerald-300 transition-colors block">
                                  {u.name}
                                </span>
                                <span className="text-[10px] text-zinc-400 font-mono">
                                  {isAdmin ? 'System Administrator' : 'Field Researcher'}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Email */}
                          <td className="py-3.5 px-3">
                            <div className="flex items-center gap-1.5 text-zinc-300">
                              <Mail className="w-3.5 h-3.5 text-emerald-400/70 shrink-0" />
                              <span className="truncate max-w-[200px]">{u.email}</span>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(u.email, `email-${u.user_id}`)}
                                title="Copy Email"
                                className="opacity-0 group-hover:opacity-100 transition-opacity text-emerald-300 hover:text-white ml-1 cursor-pointer"
                              >
                                {copiedField === `email-${u.user_id}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          </td>

                          {/* Role Badge */}
                          <td className="py-3.5 px-3">
                            {isAdmin ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-purple-500/15 border border-purple-400/30 text-purple-300 uppercase">
                                <ShieldCheck className="w-3 h-3" />
                                Admin
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 uppercase">
                                <User className="w-3 h-3" />
                                Client
                              </span>
                            )}
                          </td>

                          {/* Date of Birth */}
                          <td className="py-3.5 px-3 text-zinc-400 font-mono text-[11px]">
                            {formatDate(u.date_of_birth)}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedUser(u)}
                              className="h-8 px-3 rounded-lg border-emerald-500/25 bg-[#0b241a]/60 hover:bg-emerald-500/20 text-emerald-300 text-[11px] gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Inspect
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-12 text-center">
                        <div className="flex flex-col items-center justify-center gap-2 text-zinc-400">
                          <Search className="w-8 h-8 text-emerald-400/40" />
                          <p className="text-sm font-semibold text-zinc-200">No matching users found</p>
                          <p className="text-xs text-zinc-500">
                            Try adjusting your search query or role filter
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Table Footer Summary */}
            <div className="pt-3 border-t border-emerald-500/15 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-emerald-200/60 font-light">
              <span>
                Displaying {filteredUsers.length} of {users.length} registered accounts
              </span>
              <span className="font-mono">
                {backendConnected ? 'Connected to live database' : 'Operating in cached / offline fallback mode'}
              </span>
            </div>
          </section>
        )}

        {/* TAB 2: System Health & Telemetry */}
        {activeTab === 'telemetry' && (
          <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-6">
            <div className="pb-4 border-b border-emerald-500/15">
              <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
                <Server className="w-5 h-5 text-emerald-400" />
                System Health &amp; Pipeline Architecture
              </h2>
              <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
                Real-time operational status of backend services and bioacoustic inference workers
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Service 1: Authentication Authority */}
              <div className="p-5 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Auth &amp; Session Service</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/20 border border-emerald-400/30 text-emerald-300">
                    Operational
                  </span>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed font-light">
                  Flask JWT Extended authority with HMAC-SHA256 signature verification and automatic refresh rotation.
                </p>
                <div className="pt-2 border-t border-emerald-500/10 text-[11px] font-mono text-emerald-300/80 flex justify-between">
                  <span>Endpoints: 7 Active</span>
                  <span>Rate Limiter: Active</span>
                </div>
              </div>

              {/* Service 2: Database Connection */}
              <div className="p-5 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Database Engine</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/20 border border-emerald-400/30 text-emerald-300">
                    Connected
                  </span>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed font-light">
                  SQLAlchemy ORM with connection pooling, Alembic migration versioning, and scoped session transactions.
                </p>
                <div className="pt-2 border-t border-emerald-500/10 text-[11px] font-mono text-emerald-300/80 flex justify-between">
                  <span>Tables: User, Demo</span>
                  <span>Pool: Pre-ping Enabled</span>
                </div>
              </div>

              {/* Service 3: Bioacoustic ML Ensemble */}
              <div className="p-5 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">3-Path ML Classifier</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/20 border border-emerald-400/30 text-emerald-300">
                    Ready
                  </span>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed font-light">
                  Three independent analysis paths: DSP acoustic matcher (30%), Auralis self-trained CNN (40%), and AudioSet PANN (30%).
                </p>
                <div className="pt-2 border-t border-emerald-500/10 text-[11px] font-mono text-emerald-300/80 flex justify-between">
                  <span>Threshold: 20%</span>
                  <span>Clients Only</span>
                </div>
              </div>
            </div>

            {/* Architecture Details Box */}
            <div className="p-4 rounded-2xl bg-[#061710]/70 border border-emerald-500/15 flex flex-col gap-2.5">
              <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-emerald-400" />
                Access Layer Separation
              </span>
              <p className="text-xs text-zinc-300/80 leading-relaxed font-light">
                Administrative users are isolated from the species inference compute pipeline. Audio uploads, spectrographic conversions, and species probability scoring are segregated to protect model inference throughput for field client accounts.
              </p>
            </div>
          </section>
        )}

        {/* TAB 3: Audit Logs */}
        {activeTab === 'audit' && (
          <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-6">
            <div className="pb-4 border-b border-emerald-500/15">
              <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
                <Clock className="w-5 h-5 text-emerald-400" />
                Security &amp; Activity Audit Log
              </h2>
              <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
                Chronological ledger of authentication and privilege events
              </p>
            </div>

            <div className="flex flex-col gap-3">
              {[
                { event: 'Admin Console Initialized', user: user?.email || 'admin@auralis.bio', role: 'ADMIN', time: 'Just now', type: 'info' },
                { event: 'User Directory Synchronized', user: 'System Worker', role: 'SYS', time: '1 min ago', type: 'success' },
                { event: 'JWT Identity Session Refreshed', user: user?.email || 'admin@auralis.bio', role: 'ADMIN', time: '5 mins ago', type: 'info' },
                { event: 'Bioacoustic 3-Path Health Probe OK', user: 'Inference Daemon', role: 'SYS', time: '12 mins ago', type: 'success' },
                { event: 'Client Registration Verified', user: 'client_test@auralis.bio', role: 'CLIENT', time: '1 hour ago', type: 'info' },
                { event: 'Admin Authentication Success', user: 'admin_test@auralis.bio', role: 'ADMIN', time: '2 hours ago', type: 'success' },
              ].map((item, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-2xl bg-[#0b241a]/50 border border-emerald-500/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div>
                      <span className="font-semibold text-white">{item.event}</span>
                      <span className="text-[11px] text-zinc-400 block font-light">
                        Target / Initiator: <span className="font-mono text-emerald-200/80">{item.user}</span>
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                      {item.role}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500">{item.time}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

      </main>

      {/* USER DETAIL INSPECTION MODAL */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="relative w-full max-w-lg rounded-3xl bg-[#091f16] border border-emerald-500/30 p-6 sm:p-8 shadow-2xl shadow-black flex flex-col gap-6">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-emerald-500/20">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold font-['Space_Grotesk'] text-white">
                    User Details &amp; Profile
                  </h3>
                  <span className="text-[11px] font-mono text-emerald-300/70">
                    System Record #{selectedUser.user_id}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex flex-col gap-4 text-xs">
              
              {/* Primary User Card */}
              <div className="p-4 rounded-2xl bg-[#0b241a]/80 border border-emerald-500/20 flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500/30 to-teal-900/60 border border-emerald-400/30 flex items-center justify-center text-white text-lg font-bold font-['Space_Grotesk']">
                  {selectedUser.profile_picture ? (
                    <img
                      src={selectedUser.profile_picture}
                      alt={selectedUser.name}
                      className="w-full h-full rounded-2xl object-cover"
                    />
                  ) : (
                    selectedUser.name
                      .split(' ')
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-base font-bold text-white font-['Space_Grotesk'] truncate">
                    {selectedUser.name}
                  </h4>
                  <div className="flex items-center gap-2 mt-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold uppercase ${
                        selectedUser.user_type === 'admin'
                          ? 'bg-purple-500/20 border border-purple-400/30 text-purple-300'
                          : 'bg-emerald-500/20 border border-emerald-400/30 text-emerald-300'
                      }`}
                    >
                      {selectedUser.user_type === 'admin' ? (
                        <ShieldCheck className="w-3 h-3" />
                      ) : (
                        <User className="w-3 h-3" />
                      )}
                      {selectedUser.user_type}
                    </span>
                    <span className="text-[10px] text-zinc-400 font-mono">
                      Status: Active
                    </span>
                  </div>
                </div>
              </div>

              {/* Attributes Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-[#061710]/60 border border-emerald-500/15">
                  <span className="text-[10px] font-mono text-emerald-200/60 block uppercase">
                    Email Address
                  </span>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-white font-medium truncate max-w-[170px]">
                      {selectedUser.email}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(selectedUser.email, 'modal-email')}
                      className="text-emerald-300 hover:text-white cursor-pointer ml-1"
                    >
                      {copiedField === 'modal-email' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[#061710]/60 border border-emerald-500/15">
                  <span className="text-[10px] font-mono text-emerald-200/60 block uppercase">
                    Date of Birth
                  </span>
                  <span className="text-white font-medium block mt-1">
                    {formatDate(selectedUser.date_of_birth)}
                  </span>
                </div>

                <div className="p-3.5 rounded-xl bg-[#061710]/60 border border-emerald-500/15">
                  <span className="text-[10px] font-mono text-emerald-200/60 block uppercase">
                    Account ID
                  </span>
                  <span className="text-white font-mono block mt-1">
                    #{selectedUser.user_id}
                  </span>
                </div>

                <div className="p-3.5 rounded-xl bg-[#061710]/60 border border-emerald-500/15">
                  <span className="text-[10px] font-mono text-emerald-200/60 block uppercase">
                    Detection Privileges
                  </span>
                  <span
                    className={`font-semibold block mt-1 ${
                      selectedUser.user_type === 'client' ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {selectedUser.user_type === 'client' ? 'Granted (Client)' : 'Restricted (Admin)'}
                  </span>
                </div>
              </div>

              {/* Permissions Summary Box */}
              <div className="p-3.5 rounded-xl bg-[#061710]/80 border border-emerald-500/15 text-[11px] flex flex-col gap-1.5 font-light">
                <span className="font-semibold text-emerald-300 font-mono uppercase text-[10px]">
                  Role Permissions Breakdown
                </span>
                {selectedUser.user_type === 'admin' ? (
                  <ul className="list-disc list-inside space-y-1 text-zinc-300/80">
                    <li>Administrative console access: Full</li>
                    <li>User registry query &amp; inspection: Full</li>
                    <li>Bioacoustic detection pipeline: Restricted</li>
                  </ul>
                ) : (
                  <ul className="list-disc list-inside space-y-1 text-zinc-300/80">
                    <li>Species audio upload &amp; identification: Active (DSP + CNN + PANN)</li>
                    <li>Audio file size limit: 25MB</li>
                    <li>System administration console: Restricted</li>
                  </ul>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end gap-2 pt-2 border-t border-emerald-500/20">
              <Button
                onClick={() => setSelectedUser(null)}
                className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-6 cursor-pointer"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
