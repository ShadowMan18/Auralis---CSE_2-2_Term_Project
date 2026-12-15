import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu, Database, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmModal } from './ConfirmModal';
import { rebuildFingerprints, type LibraryStatsResponse } from '@/services/admin_api';

interface LibraryStatusTabProps {
  stats: LibraryStatsResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function LibraryStatusTab({ stats, loading, onRefresh }: LibraryStatusTabProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleRebuild = async () => {
    setRebuilding(true);
    setBanner(null);
    try {
      const res = await rebuildFingerprints();
      setBanner({
        type: 'ok',
        text: `Rebuilt ${res.recordings_rebuilt} recording(s) into ${res.fingerprint_count.toLocaleString()} hashes (library v${res.library_version}, config v${res.fingerprint_config_version}).`,
      });
      setConfirmOpen(false);
      onRefresh();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Rebuild failed.',
      });
      setConfirmOpen(false);
    } finally {
      setRebuilding(false);
    }
  };

  return (
    <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-emerald-500/15">
        <div>
          <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
            <Cpu className="w-5 h-5 text-emerald-400" />
            Library Status &amp; Fingerprint Index
          </h2>
          <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
            In-memory AudioMatcher index metrics, active DSP settings, and full index rebuild
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            className="rounded-full border-emerald-500/30 bg-[#0b241a]/60 text-emerald-200 text-xs gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setConfirmOpen(true)}
            disabled={rebuilding}
            className="rounded-full bg-amber-400 hover:bg-amber-300 text-amber-950 font-semibold text-xs px-4 cursor-pointer"
          >
            Rebuild Fingerprints
          </Button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2.5 ${
            banner.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-200'
              : 'bg-red-950/60 border-red-500/30 text-red-200'
          }`}
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {loading || !stats ? (
        <div className="py-10 text-center text-xs text-zinc-400">Loading library status...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15">
              <span className="text-[10px] font-mono uppercase text-emerald-200/60">DB Library Version</span>
              <div className="text-2xl font-bold font-['Space_Grotesk'] text-white mt-1">
                v{stats.library_version}
              </div>
              <span className="text-[11px] text-zinc-400 block mt-1">
                {stats.last_updated ? new Date(stats.last_updated).toLocaleString() : 'Never updated'}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15">
              <span className="text-[10px] font-mono uppercase text-emerald-200/60">In-Memory Matcher</span>
              <div className="text-2xl font-bold font-['Space_Grotesk'] text-emerald-300 mt-1">
                {stats.matcher_index.loaded ? `Loaded (v${stats.matcher_index.library_version ?? 0})` : 'Not Loaded'}
              </div>
              <span className="text-[11px] text-zinc-400 block mt-1">
                {stats.matcher_index.recording_count} recordings · {stats.matcher_index.variant_entries} variant refs
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15">
              <span className="text-[10px] font-mono uppercase text-emerald-200/60">Index Hash Buckets</span>
              <div className="text-2xl font-bold font-['Space_Grotesk'] text-white mt-1">
                {stats.matcher_index.hash_buckets.toLocaleString()}
              </div>
              <span className="text-[11px] text-zinc-400 block mt-1">
                {stats.fingerprint_count.toLocaleString()} total rows in Neon
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#0b241a]/60 border border-emerald-500/15">
              <span className="text-[10px] font-mono uppercase text-emerald-200/60">Config Compatibility</span>
              <div
                className={`text-lg font-bold font-['Space_Grotesk'] mt-1 ${
                  stats.config_matches_current ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {stats.config_matches_current ? 'Matched' : 'Mismatch Detected'}
              </div>
              <span className="text-[11px] text-zinc-400 block mt-1">
                fingerprint_config v{stats.fingerprint_config.version}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <Database className="w-4 h-4" />
              Stored Fingerprint Configuration (pipeline_config.py snapshot)
            </div>
            <pre className="p-4 rounded-2xl bg-[#061710]/80 border border-emerald-500/15 text-[11px] font-mono text-emerald-100/90 overflow-x-auto max-h-96">
              {JSON.stringify(stats.fingerprint_config.config, null, 2)}
            </pre>
          </div>
        </>
      )}

      <ConfirmModal
        open={confirmOpen}
        title="Rebuild All Fingerprints?"
        description="This re-decodes every recording stored in Neon's recording_audio table, re-runs the full pitch/rate augmentation grid and STFT keypoint extractor with current pipeline_config.py settings, replaces all fingerprint rows, and bumps library_version. This can take a while on large libraries. Existing cnn_trained flags are preserved."
        confirmLabel="Yes, Rebuild All Fingerprints"
        busy={rebuilding}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleRebuild}
      />
    </section>
  );
}
