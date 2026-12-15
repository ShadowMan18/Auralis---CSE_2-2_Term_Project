import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileAudio,
  Loader2,
  Pause,
  Play,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmModal } from './ConfirmModal';
import { formatBytes } from './AdminOverviewTab';
import {
  bulkDeleteRecordings,
  deleteRecording,
  fetchRecordingAudioBlob,
  fetchRecordings,
  markCnnTrained,
  updateRecording,
  uploadRecordings,
  type RecordingItem,
  type SpeciesItem,
  type UploadBatchResponse,
} from '@/services/admin_api';

interface RecordingsTabProps {
  species: SpeciesItem[];
  onDataChanged: () => void;
}

export function RecordingsTab({ species, onDataChanged }: RecordingsTabProps) {
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Filters, sort & pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [speciesFilter, setSpeciesFilter] = useState<number | ''>('');
  const [trainedFilter, setTrainedFilter] = useState<'' | 'true' | 'false'>('');
  const [formatFilter, setFormatFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Selection
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Inline audio playback
  const [playingRec, setPlayingRec] = useState<RecordingItem | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioLoadingId, setAudioLoadingId] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadSpeciesId, setUploadSpeciesId] = useState<number | ''>('');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [uploadSource, setUploadSource] = useState('');
  const [uploadLicense, setUploadLicense] = useState('');
  const [uploadLocation, setUploadLocation] = useState('');
  const [uploadRecordedAt, setUploadRecordedAt] = useState('');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<UploadBatchResponse | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Edit modal
  const [editTarget, setEditTarget] = useState<RecordingItem | null>(null);
  const [editSpeciesId, setEditSpeciesId] = useState<number>(0);
  const [editSource, setEditSource] = useState('');
  const [editLicense, setEditLicense] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editRecordedAt, setEditRecordedAt] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete confirmation
  const [deleteTargets, setDeleteTargets] = useState<RecordingItem[]>([]);
  const [deleting, setDeleting] = useState(false);

  // Bulk mark CNN trained modal
  const [markModalOpen, setMarkModalOpen] = useState(false);
  const [markVersion, setMarkVersion] = useState('phase2');
  const [markingCnn, setMarkingCnn] = useState(false);

  const loadRecordings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchRecordings({
        page,
        page_size: 15,
        species_id: speciesFilter,
        cnn_trained: trainedFilter,
        format: formatFilter,
        q: searchQuery,
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      setRecordings(res.recordings);
      setTotalPages(res.pagination.total_pages);
      setTotalCount(res.pagination.total);
      setSelectedIds([]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load recordings.');
    } finally {
      setLoading(false);
    }
  }, [page, speciesFilter, trainedFilter, formatFilter, searchQuery, sortBy, sortDir]);

  useEffect(() => {
    loadRecordings();
  }, [loadRecordings]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const handlePlayToggle = async (rec: RecordingItem) => {
    if (playingRec?.id === rec.id && audioRef.current) {
      if (audioRef.current.paused) {
        audioRef.current.play().catch(() => setIsAudioPlaying(false));
      } else {
        audioRef.current.pause();
      }
      return;
    }

    setAudioLoadingId(rec.id);
    setBanner(null);
    try {
      const blob = await fetchRecordingAudioBlob(rec.id);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      const nextUrl = URL.createObjectURL(blob);
      setAudioUrl(nextUrl);
      setPlayingRec(rec);
      setIsAudioPlaying(true);
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not stream recording audio.',
      });
      setIsAudioPlaying(false);
    } finally {
      setAudioLoadingId(null);
    }
  };

  const stopPlayback = () => {
    if (audioRef.current) audioRef.current.pause();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setPlayingRec(null);
    setIsAudioPlaying(false);
  };

  const openUploadModal = () => {
    setUploadSpeciesId(species[0]?.id ?? '');
    setPendingFiles([]);
    setUploadSource('');
    setUploadLicense('');
    setUploadLocation('');
    setUploadRecordedAt('');
    setUploadNotes('');
    setUploadResult(null);
    setUploadError(null);
    setUploadOpen(true);
  };

  const handleSelectFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    setPendingFiles((prev) => [...prev, ...Array.from(fileList)]);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!uploadSpeciesId) {
      setUploadError('Please select a species.');
      return;
    }
    if (pendingFiles.length === 0) {
      setUploadError('Please choose at least one audio file.');
      return;
    }

    const formData = new FormData();
    formData.append('species_id', String(uploadSpeciesId));
    pendingFiles.forEach((f) => formData.append('files', f));
    if (uploadSource.trim()) formData.append('source', uploadSource.trim());
    if (uploadLicense.trim()) formData.append('license', uploadLicense.trim());
    if (uploadLocation.trim()) formData.append('location', uploadLocation.trim());
    if (uploadRecordedAt.trim()) formData.append('recorded_at', uploadRecordedAt.trim());
    if (uploadNotes.trim()) formData.append('notes', uploadNotes.trim());

    setUploading(true);
    try {
      const res = await uploadRecordings(formData);
      setUploadResult(res);
      setPendingFiles([]);
      loadRecordings();
      onDataChanged();
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const openEditModal = (rec: RecordingItem) => {
    setEditTarget(rec);
    setEditSpeciesId(rec.species_id);
    setEditSource(rec.source || '');
    setEditLicense(rec.license || '');
    setEditLocation(rec.location || '');
    setEditRecordedAt(rec.recorded_at || '');
    setEditNotes(rec.notes || '');
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await updateRecording(editTarget.id, {
        species_id: editSpeciesId,
        source: editSource.trim() || null,
        license: editLicense.trim() || null,
        location: editLocation.trim() || null,
        recorded_at: editRecordedAt.trim() || null,
        notes: editNotes.trim() || null,
      });
      setEditTarget(null);
      if (res.warning) {
        setBanner({ type: 'warn', text: res.warning });
      } else {
        setBanner({ type: 'ok', text: `Updated ${res.recording.reference_name}.` });
      }
      loadRecordings();
      onDataChanged();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Failed to update recording.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleCnnSingle = async (rec: RecordingItem) => {
    setBanner(null);
    try {
      const next = !rec.cnn_trained;
      await markCnnTrained([rec.id], next, next ? 'manual' : undefined);
      setBanner({
        type: 'ok',
        text: `${rec.reference_name} marked cnn_trained = ${next ? 'Yes' : 'No'}.`,
      });
      loadRecordings();
      onDataChanged();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed updating CNN status.',
      });
    }
  };

  const handleBulkMarkCnn = async (trained: boolean) => {
    if (selectedIds.length === 0) return;
    setMarkingCnn(true);
    setBanner(null);
    try {
      await markCnnTrained(selectedIds, trained, trained ? markVersion.trim() || 'manual' : undefined);
      setMarkModalOpen(false);
      setBanner({
        type: 'ok',
        text: `Updated ${selectedIds.length} recording(s) to cnn_trained = ${trained ? 'Yes' : 'No'}.`,
      });
      loadRecordings();
      onDataChanged();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed bulk CNN update.',
      });
    } finally {
      setMarkingCnn(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleteTargets.length === 0) return;
    setDeleting(true);
    setBanner(null);
    const hasTrained = deleteTargets.some((r) => r.cnn_trained);
    try {
      if (deleteTargets.length === 1) {
        await deleteRecording(deleteTargets[0].id, hasTrained);
      } else {
        await bulkDeleteRecordings(
          deleteTargets.map((r) => r.id),
          hasTrained
        );
      }
      if (playingRec && deleteTargets.some((r) => r.id === playingRec.id)) {
        stopPlayback();
      }
      setBanner({
        type: 'ok',
        text: `Deleted ${deleteTargets.length} recording(s) and updated live matcher index.`,
      });
      setDeleteTargets([]);
      loadRecordings();
      onDataChanged();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
      setDeleteTargets([]);
    } finally {
      setDeleting(false);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === recordings.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(recordings.map((r) => r.id));
    }
  };

  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const cnnTrainedInDelete = deleteTargets.filter((r) => r.cnn_trained).length;

  return (
    <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-emerald-500/15">
        <div>
          <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
            <FileAudio className="w-5 h-5 text-emerald-400" />
            Reference Recordings Library ({totalCount})
          </h2>
          <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
            Upload reference clips, inspect metadata, play audio, and manage CNN training flags
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={openUploadModal}
          className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-4 gap-1.5 cursor-pointer self-start sm:self-center"
        >
          <UploadCloud className="w-4 h-4" />
          Upload Recordings
        </Button>
      </div>

      {/* Status banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-200'
              : banner.type === 'warn'
              ? 'bg-amber-950/60 border-amber-500/40 text-amber-200'
              : 'bg-red-950/60 border-red-500/30 text-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="text-zinc-400 hover:text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inline Audio Player */}
      {playingRec && audioUrl && (
        <div className="p-3.5 rounded-2xl bg-[#0b241a]/90 border border-emerald-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs">
            <span className="font-mono text-emerald-300 font-semibold">{playingRec.reference_name}</span>
            <span className="text-zinc-400 ml-2">({playingRec.species_name})</span>
          </div>
          <div className="flex items-center gap-2 flex-1 sm:max-w-md">
            <audio
              ref={audioRef}
              src={audioUrl}
              controls
              autoPlay
              onPlay={() => setIsAudioPlaying(true)}
              onPause={() => setIsAudioPlaying(false)}
              onEnded={() => setIsAudioPlaying(false)}
              className="w-full h-8"
            />
            <button
              type="button"
              onClick={stopPlayback}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              title="Close player"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-emerald-400/60" />
          <Input
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search reference (cat_001), species, source..."
            className="pl-9 h-9 bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs rounded-xl"
          />
        </div>

        <select
          value={speciesFilter}
          onChange={(e) => {
            setSpeciesFilter(e.target.value ? Number(e.target.value) : '');
            setPage(1);
          }}
          className="h-9 px-3 bg-[#0b241a]/80 border border-emerald-500/25 text-emerald-200 text-xs rounded-xl cursor-pointer"
        >
          <option value="" className="bg-[#091f16]">All Species</option>
          {species.map((sp) => (
            <option key={sp.id} value={sp.id} className="bg-[#091f16]">
              {sp.name}
            </option>
          ))}
        </select>

        <select
          value={trainedFilter}
          onChange={(e) => {
            setTrainedFilter(e.target.value as '' | 'true' | 'false');
            setPage(1);
          }}
          className="h-9 px-3 bg-[#0b241a]/80 border border-emerald-500/25 text-emerald-200 text-xs rounded-xl cursor-pointer"
        >
          <option value="" className="bg-[#091f16]">CNN: All</option>
          <option value="false" className="bg-[#091f16]">CNN: Untrained (No)</option>
          <option value="true" className="bg-[#091f16]">CNN: Trained (Yes)</option>
        </select>

        <select
          value={formatFilter}
          onChange={(e) => {
            setFormatFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 bg-[#0b241a]/80 border border-emerald-500/25 text-emerald-200 text-xs rounded-xl cursor-pointer"
        >
          <option value="" className="bg-[#091f16]">All Formats</option>
          {['flac', 'mp3', 'ogg', 'm4a', 'wav'].map((fmt) => (
            <option key={fmt} value={fmt} className="bg-[#091f16]">{fmt.toUpperCase()}</option>
          ))}
        </select>

        <select
          value={`${sortBy}:${sortDir}`}
          onChange={(e) => {
            const [col, dir] = e.target.value.split(':');
            setSortBy(col);
            setSortDir(dir as 'asc' | 'desc');
          }}
          className="h-9 px-3 bg-[#0b241a]/80 border border-emerald-500/25 text-emerald-200 text-xs rounded-xl cursor-pointer"
        >
          <option value="created_at:desc" className="bg-[#091f16]">Newest First</option>
          <option value="created_at:asc" className="bg-[#091f16]">Oldest First</option>
          <option value="reference_name:asc" className="bg-[#091f16]">Reference Name (A-Z)</option>
          <option value="duration_s:desc" className="bg-[#091f16]">Longest Duration</option>
          <option value="size_bytes:desc" className="bg-[#091f16]">Largest Size</option>
        </select>
      </div>

      {/* Bulk actions bar */}
      {selectedIds.length > 0 && (
        <div className="p-3 rounded-2xl bg-emerald-950/60 border border-emerald-400/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-emerald-200">
            {selectedIds.length} recording(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setMarkModalOpen(true)}
              className="h-7 px-3 rounded-full border-emerald-400/30 bg-emerald-500/15 text-emerald-200 text-[11px] cursor-pointer"
            >
              <Sparkles className="w-3 h-3 mr-1" />
              Mark CNN-Trained
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleBulkMarkCnn(false)}
              disabled={markingCnn}
              className="h-7 px-3 rounded-full border-amber-400/30 bg-amber-500/15 text-amber-200 text-[11px] cursor-pointer"
            >
              Reset CNN Flag
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() =>
                setDeleteTargets(recordings.filter((r) => selectedIds.includes(r.id)))
              }
              className="h-7 px-3 rounded-full bg-red-500/80 hover:bg-red-500 text-white text-[11px] cursor-pointer"
            >
              <Trash2 className="w-3 h-3 mr-1" />
              Delete Selected
            </Button>
          </div>
        </div>
      )}

      {/* Table */}
      {error ? (
        <div className="p-6 text-center text-xs text-red-300">{error}</div>
      ) : loading ? (
        <div className="py-12 text-center text-xs text-zinc-400">Loading recordings...</div>
      ) : recordings.length === 0 ? (
        <div className="py-12 text-center text-xs text-zinc-400">
          No recordings match your filters.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-emerald-500/15 text-emerald-200/60 font-mono uppercase text-[11px] tracking-wider">
                <th className="py-3 px-2 w-8">
                  <input
                    type="checkbox"
                    checked={recordings.length > 0 && selectedIds.length === recordings.length}
                    onChange={toggleSelectAll}
                    className="accent-emerald-400 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-2">Reference</th>
                <th className="py-3 px-2">Species</th>
                <th className="py-3 px-2">Duration</th>
                <th className="py-3 px-2">Format / Size</th>
                <th className="py-3 px-2">Uploaded</th>
                <th className="py-3 px-2">CNN Trained</th>
                <th className="py-3 px-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-500/10">
              {recordings.map((rec) => {
                const isThisPlaying = playingRec?.id === rec.id && isAudioPlaying;
                return (
                  <tr key={rec.id} className="hover:bg-emerald-500/5 transition-colors">
                    <td className="py-3 px-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(rec.id)}
                        onChange={() => toggleSelectOne(rec.id)}
                        className="accent-emerald-400 cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-2 font-mono text-emerald-300 font-semibold whitespace-nowrap">
                      {rec.reference_name}
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      <span className="text-white">{rec.species_name}</span>
                    </td>
                    <td className="py-3 px-2 font-mono text-zinc-300 whitespace-nowrap">
                      {rec.duration_s.toFixed(2)}s
                    </td>
                    <td className="py-3 px-2 font-mono text-zinc-300 whitespace-nowrap">
                      <span className="uppercase">{rec.format}</span> · {formatBytes(rec.size_bytes)}
                    </td>
                    <td className="py-3 px-2 text-[11px] text-zinc-400 whitespace-nowrap">
                      <span>{rec.uploaded_by_name || 'Seed'}</span>
                      <span className="font-mono text-[10px] ml-1.5 text-zinc-500">
                        {rec.created_at ? new Date(rec.created_at).toLocaleDateString() : ''}
                      </span>
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleCnnSingle(rec)}
                        title="Click to toggle CNN-trained status"
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border cursor-pointer ${
                          rec.cnn_trained
                            ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                            : 'bg-zinc-800/60 border-zinc-600/40 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {rec.cnn_trained ? `Yes (${rec.cnn_model_version || 'v'})` : 'No'}
                      </button>
                    </td>
                    <td className="py-3 px-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handlePlayToggle(rec)}
                          disabled={audioLoadingId === rec.id}
                          title={isThisPlaying ? 'Pause audio' : 'Play audio'}
                          className="h-7 px-2 rounded-lg border-emerald-500/25 bg-[#0b241a]/60 text-emerald-300 cursor-pointer"
                        >
                          {audioLoadingId === rec.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isThisPlaying ? (
                            <Pause className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(rec)}
                          title="Edit metadata / change species"
                          className="h-7 px-2 rounded-lg border-emerald-500/25 bg-[#0b241a]/60 text-emerald-300 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleteTargets([rec])}
                          title="Delete recording"
                          className="h-7 px-2 rounded-lg border-red-500/25 bg-red-950/20 text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      <div className="pt-3 border-t border-emerald-500/15 flex items-center justify-between text-xs text-zinc-400">
        <span>
          Page {page} of {totalPages} ({totalCount} total)
        </span>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="h-8 px-3 rounded-lg border-emerald-500/25 bg-[#0b241a]/60 text-zinc-200 text-xs cursor-pointer"
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="h-8 px-3 rounded-lg border-emerald-500/25 bg-[#0b241a]/60 text-zinc-200 text-xs cursor-pointer"
          >
            Next
          </Button>
        </div>
      </div>

      {/* Multi-file Upload Modal (portaled to document.body) */}
      {uploadOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <form
              onSubmit={handleUploadSubmit}
              className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#091f16] border border-emerald-500/30 p-6 shadow-2xl flex flex-col gap-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-emerald-500/20">
                <h3 className="text-base font-bold font-['Space_Grotesk'] text-white">
                  Upload Reference Recordings
                </h3>
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  disabled={uploading}
                  className="p-1.5 rounded-xl text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {uploadError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200">
                  {uploadError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-emerald-200">Target Species *</Label>
                  <select
                    value={uploadSpeciesId}
                    onChange={(e) => setUploadSpeciesId(e.target.value ? Number(e.target.value) : '')}
                    className="h-10 px-3 bg-[#0b241a]/80 border border-emerald-500/25 text-white text-xs rounded-xl"
                  >
                    {species.map((sp) => (
                      <option key={sp.id} value={sp.id} className="bg-[#091f16]">
                        {sp.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-emerald-200">Audio Files (max 10MB each)</Label>
                  <Input
                    type="file"
                    multiple
                    accept=".wav,.flac,.mp3,.ogg,.m4a"
                    onChange={(e) => handleSelectFiles(e.target.files)}
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-xs text-zinc-200 file:text-emerald-300"
                  />
                </div>
              </div>

              {pendingFiles.length > 0 && (
                <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto p-3 rounded-2xl bg-[#061710]/70 border border-emerald-500/15">
                  {pendingFiles.map((file, idx) => (
                    <div key={`${file.name}-${idx}`} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-zinc-200 truncate">{file.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-zinc-400">{formatBytes(file.size)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-zinc-400 hover:text-red-300 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">Source (optional)</Label>
                  <Input
                    value={uploadSource}
                    onChange={(e) => setUploadSource(e.target.value)}
                    placeholder="e.g. Xeno-canto XC12345"
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">License (optional)</Label>
                  <Input
                    value={uploadLicense}
                    onChange={(e) => setUploadLicense(e.target.value)}
                    placeholder="e.g. CC BY-SA 4.0"
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">Location (optional)</Label>
                  <Input
                    value={uploadLocation}
                    onChange={(e) => setUploadLocation(e.target.value)}
                    placeholder="e.g. Sundarbans"
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">Recorded Date (optional)</Label>
                  <Input
                    type="date"
                    value={uploadRecordedAt}
                    onChange={(e) => setUploadRecordedAt(e.target.value)}
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <Label className="text-xs text-emerald-200">Notes (optional)</Label>
                <Textarea
                  value={uploadNotes}
                  onChange={(e) => setUploadNotes(e.target.value)}
                  rows={2}
                  className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                />
              </div>

              {uploadResult && (
                <div className="p-3.5 rounded-2xl bg-[#061710]/80 border border-emerald-500/20 flex flex-col gap-2 text-xs">
                  <div className="font-semibold text-white">
                    Result: {uploadResult.summary.created} created · {uploadResult.summary.duplicate} duplicate · {uploadResult.summary.rejected} rejected
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {uploadResult.results.map((r, i) => (
                      <div key={i} className="flex items-start justify-between gap-2 text-[11px]">
                        <span className="font-mono text-zinc-200 truncate">{r.filename}</span>
                        <span
                          className={`font-mono shrink-0 ${
                            r.status === 'created'
                              ? 'text-emerald-300'
                              : r.status === 'duplicate'
                              ? 'text-amber-300'
                              : 'text-red-300'
                          }`}
                        >
                          {r.status === 'created'
                            ? `created (${r.recording?.reference_name})`
                            : r.status === 'duplicate'
                            ? r.message
                            : r.error}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-emerald-500/15">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploading}
                  onClick={() => setUploadOpen(false)}
                  className="rounded-full border-emerald-500/30 bg-[#0b241a]/60 text-zinc-200 text-xs px-4 cursor-pointer"
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={uploading || pendingFiles.length === 0}
                  className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-5 cursor-pointer gap-1.5"
                >
                  {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {uploading ? 'Uploading & Fingerprinting...' : `Upload ${pendingFiles.length} File(s)`}
                </Button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Edit Metadata / Species Modal (portaled to document.body) */}
      {editTarget &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <form
              onSubmit={handleEditSubmit}
              className="w-full max-w-lg rounded-3xl bg-[#091f16] border border-emerald-500/30 p-6 shadow-2xl flex flex-col gap-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-emerald-500/20">
                <div>
                  <h3 className="text-base font-bold font-['Space_Grotesk'] text-white">
                    Edit {editTarget.reference_name}
                  </h3>
                  <span className="text-[11px] font-mono text-zinc-400">{editTarget.original_name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="p-1.5 rounded-xl text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {editError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200">
                  {editError}
                </div>
              )}

              <div className="flex flex-col gap-1">
                <Label className="text-xs text-emerald-200">Species</Label>
                <select
                  value={editSpeciesId}
                  onChange={(e) => setEditSpeciesId(Number(e.target.value))}
                  className="h-9 px-3 bg-[#0b241a]/80 border border-emerald-500/25 text-white text-xs rounded-xl"
                >
                  {species.map((sp) => (
                    <option key={sp.id} value={sp.id} className="bg-[#091f16]">
                      {sp.name}
                    </option>
                  ))}
                </select>
                {editSpeciesId !== editTarget.species_id && editTarget.cnn_trained && (
                  <div className="mt-1 p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/40 text-[11px] text-amber-200">
                    Warning: this recording has <code className="font-mono">cnn_trained = TRUE</code>. Changing species assigns a new sequence number and resets <code className="font-mono">cnn_trained</code> to <code className="font-mono">FALSE</code>.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">Source</Label>
                  <Input
                    value={editSource}
                    onChange={(e) => setEditSource(e.target.value)}
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">License</Label>
                  <Input
                    value={editLicense}
                    onChange={(e) => setEditLicense(e.target.value)}
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">Location</Label>
                  <Input
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-emerald-200">Recorded Date</Label>
                  <Input
                    type="date"
                    value={editRecordedAt}
                    onChange={(e) => setEditRecordedAt(e.target.value)}
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <Label className="text-xs text-emerald-200">Notes</Label>
                <Textarea
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  rows={2}
                  className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-emerald-500/15">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEditTarget(null)}
                  className="rounded-full border-emerald-500/30 bg-[#0b241a]/60 text-zinc-200 text-xs px-4 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingEdit}
                  className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-5 cursor-pointer gap-1.5"
                >
                  {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Bulk Mark CNN Trained Modal (portaled to document.body) */}
      {markModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-3xl bg-[#091f16] border border-emerald-500/30 p-6 shadow-2xl flex flex-col gap-4">
              <h3 className="text-base font-bold font-['Space_Grotesk'] text-white">
                Mark {selectedIds.length} Recording(s) as CNN-Trained
              </h3>
              <div className="flex flex-col gap-1">
                <Label className="text-xs text-emerald-200">CNN Model Version</Label>
                <Input
                  value={markVersion}
                  onChange={(e) => setMarkVersion(e.target.value)}
                  placeholder="e.g. phase2"
                  className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMarkModalOpen(false)}
                  className="rounded-full border-emerald-500/30 text-zinc-200 text-xs px-4 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={markingCnn}
                  onClick={() => handleBulkMarkCnn(true)}
                  className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-4 cursor-pointer gap-1.5"
                >
                  {markingCnn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {markingCnn ? 'Updating...' : 'Confirm'}
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <ConfirmModal
        open={deleteTargets.length > 0}
        title={`Delete ${deleteTargets.length} Recording(s)?`}
        description="This permanently removes the recording metadata, stored audio bytes, and fingerprint hashes from Neon."
        warningText={
          cnnTrainedInDelete > 0
            ? `${cnnTrainedInDelete} of the selected recording(s) already have cnn_trained = TRUE. The current CNN model was trained on this audio; deleting it breaks reproducibility unless you retrain.`
            : null
        }
        confirmLabel="Yes, Delete"
        destructive
        busy={deleting}
        onCancel={() => setDeleteTargets([])}
        onConfirm={handleConfirmDelete}
      />
    </section>
  );
}
