import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Edit3, Loader2, Plus, Tag, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmModal } from './ConfirmModal';
import {
  createSpecies,
  deleteSpecies,
  updateSpecies,
  type SpeciesItem,
} from '@/services/admin_api';

interface SpeciesTabProps {
  species: SpeciesItem[];
  loading: boolean;
  onRefresh: () => void;
  onJumpToPannForCategory?: (slug: string) => void;
}

export function SpeciesTab({
  species,
  loading,
  onRefresh,
  onJumpToPannForCategory,
}: SpeciesTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SpeciesItem | null>(null);
  const [name, setName] = useState('');
  const [scientificName, setScientificName] = useState('');
  const [description, setDescription] = useState('');
  const [createPannCategory, setCreatePannCategory] = useState(true);
  const [isAnimal, setIsAnimal] = useState(true);
  const [jumpToPann, setJumpToPann] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<SpeciesItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setScientificName('');
    setDescription('');
    setCreatePannCategory(true);
    setIsAnimal(true);
    setJumpToPann(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (sp: SpeciesItem) => {
    setEditing(sp);
    setName(sp.name);
    setScientificName(sp.scientific_name || '');
    setDescription(sp.description || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('Species display name is required.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateSpecies(editing.id, {
          name: name.trim(),
          scientific_name: scientificName.trim() || null,
          description: description.trim() || null,
        });
        setActionMsg({ type: 'ok', text: `Updated species '${name.trim()}'.` });
      } else {
        const res = await createSpecies({
          name: name.trim(),
          scientific_name: scientificName.trim() || undefined,
          description: description.trim() || undefined,
          create_pann_category: createPannCategory,
          is_animal: isAnimal,
        });
        const createdSlug = res.species.slug;
        setActionMsg({
          type: 'ok',
          text: `Created species '${res.species.name}'${createPannCategory ? ' + matching PANN category' : ''}.`,
        });
        if (createPannCategory && jumpToPann && onJumpToPannForCategory) {
          setModalOpen(false);
          onRefresh();
          onJumpToPannForCategory(createdSlug);
          return;
        }
      }
      setModalOpen(false);
      onRefresh();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save species.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionMsg(null);
    try {
      await deleteSpecies(deleteTarget.id);
      setActionMsg({ type: 'ok', text: `Deleted species '${deleteTarget.name}'.` });
      setDeleteTarget(null);
      onRefresh();
    } catch (err: unknown) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete species.',
      });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-emerald-500/15">
        <div>
          <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
            <Tag className="w-5 h-5 text-emerald-400" />
            Species Registry ({species.length})
          </h2>
          <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
            Manage target classes, CNN validation readiness (&ge; 3 recordings), and PANN tag coverage
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={openCreate}
          className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-4 gap-1.5 cursor-pointer self-start sm:self-center"
        >
          <Plus className="w-4 h-4" />
          Add Species
        </Button>
      </div>

      {actionMsg && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
            actionMsg.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-200'
              : 'bg-red-950/60 border-red-500/30 text-red-200'
          }`}
        >
          {actionMsg.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{actionMsg.text}</span>
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-xs text-zinc-400">Loading species...</div>
      ) : species.length === 0 ? (
        <div className="py-12 text-center text-xs text-zinc-400">
          No species registered yet. Click &ldquo;Add Species&rdquo; to create one.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-emerald-500/15 text-emerald-200/60 font-mono uppercase text-[11px] tracking-wider">
                <th className="py-3 px-3">Species</th>
                <th className="py-3 px-3">Recordings</th>
                <th className="py-3 px-3">PANN Tags</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-500/10">
              {species.map((sp) => (
                <tr key={sp.id} className="hover:bg-emerald-500/5 transition-colors">
                  <td className="py-3.5 px-3">
                    <div className="font-semibold text-white">{sp.name}</div>
                    {sp.scientific_name && (
                      <div className="text-[11px] italic text-zinc-400">{sp.scientific_name}</div>
                    )}
                  </td>
                  <td className="py-3.5 px-3">
                    <span className="font-semibold text-white">{sp.recording_count}</span>
                    {sp.untrained_count > 0 && (
                      <span className="ml-1.5 text-[10px] font-mono text-amber-300">
                        ({sp.untrained_count} untrained)
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-3">
                    <span className="font-mono text-white">{sp.mapped_pann_tags}</span>
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="flex flex-wrap gap-1.5">
                      {!sp.cnn_validation_ready && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/15 border border-amber-400/30 text-amber-300">
                          <AlertTriangle className="w-3 h-3" />
                          &lt; {sp.cnn_min_recordings} clips (CNN val)
                        </span>
                      )}
                      {sp.mapped_pann_tags === 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-orange-500/15 border border-orange-400/30 text-orange-300">
                          <AlertTriangle className="w-3 h-3" />
                          No PANN tags
                        </span>
                      )}
                      {sp.cnn_validation_ready && sp.mapped_pann_tags > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                          Ready
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEdit(sp)}
                        className="h-8 px-2.5 rounded-lg border-emerald-500/25 bg-[#0b241a]/60 hover:bg-emerald-500/20 text-emerald-300 text-[11px] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setDeleteTarget(sp)}
                        className="h-8 px-2.5 rounded-lg border-red-500/25 bg-red-950/20 hover:bg-red-950/50 text-red-300 text-[11px] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create/Edit Modal (portaled to document.body) */}
      {modalOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <form
              onSubmit={handleSave}
              className="w-full max-w-lg rounded-3xl bg-[#091f16] border border-emerald-500/30 p-6 shadow-2xl flex flex-col gap-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-emerald-500/20">
                <h3 className="text-base font-bold font-['Space_Grotesk'] text-white">
                  {editing ? `Edit Species: ${editing.name}` : 'Add New Species'}
                </h3>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-xl text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {formError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200">
                  {formError}
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-emerald-200">Display Name *</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Great Hornbill"
                  className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-emerald-200">Scientific Name</Label>
                <Input
                  value={scientificName}
                  onChange={(e) => setScientificName(e.target.value)}
                  placeholder="e.g. Buceros bicornis"
                  className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-emerald-200">Description</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder="Optional habitat or call notes..."
                  className="bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs"
                />
              </div>

              {!editing && (
                <div className="p-3.5 rounded-2xl bg-[#0b241a]/70 border border-emerald-500/20 flex flex-col gap-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-emerald-200">
                    <input
                      type="checkbox"
                      checked={createPannCategory}
                      onChange={(e) => setCreatePannCategory(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    Create matching PANN category automatically
                  </label>
                  {createPannCategory && (
                    <div className="pl-6 flex flex-col gap-1.5 text-[11px] text-zinc-300">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isAnimal}
                          onChange={(e) => setIsAnimal(e.target.checked)}
                          className="accent-emerald-400"
                        />
                        Mark as animal candidate (include in ensemble &amp; generic suppression)
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-emerald-300">
                        <input
                          type="checkbox"
                          checked={jumpToPann}
                          onChange={(e) => setJumpToPann(e.target.checked)}
                          className="accent-emerald-400"
                        />
                        Open PANN Mappings right after saving to map AudioSet tags
                      </label>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-emerald-500/15">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setModalOpen(false)}
                  className="rounded-full border-emerald-500/30 bg-[#0b241a]/60 text-zinc-200 text-xs px-4 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-5 cursor-pointer gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Species'}
                </Button>
              </div>
            </form>
          </div>,
          document.body
        )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Species?"
        description={`Are you sure you want to delete '${deleteTarget?.name}'? This fails if any recordings still belong to it.`}
        confirmLabel="Delete Species"
        destructive
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </section>
  );
}
