import { Clock, Database, FileAudio, HardDrive, Layers, Sparkles, AlertTriangle } from 'lucide-react';
import type { LibraryStatsResponse } from '@/services/admin_api';

interface AdminOverviewTabProps {
  stats: LibraryStatsResponse | null;
  loading: boolean;
  error: string | null;
  onNavigateTab: (tab: 'recordings' | 'species' | 'pann' | 'status') => void;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDuration(seconds: number): string {
  if (!seconds) return '0s';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.round(seconds % 60);
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function AdminOverviewTab({
  stats,
  loading,
  error,
  onNavigateTab,
}: AdminOverviewTabProps) {
  if (error) {
    return (
      <div className="p-5 rounded-3xl bg-red-950/50 border border-red-500/30 text-xs text-red-200">
        Failed to load library overview: {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-200/70">Total Recordings</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
              <FileAudio className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-white">
              {loading || !stats ? '...' : stats.total_recordings}
            </div>
            <p className="text-[11px] text-emerald-200/60 mt-1">
              Across {stats ? stats.per_species.length : '...'} registered species
            </p>
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-200/70">Total Audio &amp; Storage</span>
            <div className="w-9 h-9 rounded-xl bg-teal-500/15 border border-teal-400/25 flex items-center justify-center text-teal-300">
              <HardDrive className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-emerald-300">
              {loading || !stats ? '...' : formatDuration(stats.total_duration_s)}
            </div>
            <p className="text-[11px] text-emerald-200/60 mt-1">
              {stats ? `${formatBytes(stats.storage_bytes)} stored in Neon` : '...'}
            </p>
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-200/70">Pending CNN Training</span>
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center text-amber-300">
              <Sparkles className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-amber-300">
              {loading || !stats ? '...' : stats.untrained_count}
            </div>
            <p className="text-[11px] text-amber-200/60 mt-1">
              Recordings with cnn_trained = No
            </p>
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-[#091f16]/90 border border-emerald-500/20 backdrop-blur-xl shadow-lg flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-200/70">Library Version</span>
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-400/25 flex items-center justify-center text-purple-300">
              <Database className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold font-['Space_Grotesk'] text-white">
              {loading || !stats ? '...' : `v${stats.library_version}`}
            </div>
            <p className="text-[11px] text-emerald-200/60 mt-1 flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {stats ? `${stats.fingerprint_count.toLocaleString()} hashes` : '...'}
            </p>
          </div>
        </div>
      </section>

      {stats && !stats.config_matches_current && (
        <div className="p-4 rounded-2xl bg-amber-950/50 border border-amber-500/40 flex items-center justify-between gap-4 text-xs text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              Stored fingerprint configuration does not match current <code className="font-mono">pipeline_config.py</code>. Rebuild fingerprints before ingesting new recordings.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('status')}
            className="px-3 py-1.5 rounded-full bg-amber-400 text-amber-950 font-semibold shrink-0 cursor-pointer"
          >
            Go to Library Status
          </button>
        </div>
      )}

      {/* Per-species counts */}
      <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-emerald-500/15">
          <div>
            <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-emerald-400" />
              Per-Species Reference Distribution
            </h2>
            <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
              Classes with fewer than 3 recordings use optimistic variant validation in the CNN pipeline
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('recordings')}
            className="text-xs text-emerald-300 hover:text-white underline cursor-pointer self-start sm:self-center"
          >
            Manage Recordings →
          </button>
        </div>

        {loading || !stats ? (
          <div className="py-10 text-center text-xs text-zinc-400">Loading distribution...</div>
        ) : stats.per_species.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-400">No species configured yet.</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {stats.per_species.map((sp) => (
              <div
                key={sp.species_id}
                className="p-4 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-white truncate">{sp.name}</div>
                  <div className="text-[11px] font-mono text-emerald-300/70">{sp.slug}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-lg font-bold font-['Space_Grotesk'] text-white">{sp.count}</div>
                  <div className="text-[10px] font-mono text-zinc-400">
                    {sp.untrained_count > 0 ? `${sp.untrained_count} untrained` : 'all trained'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
