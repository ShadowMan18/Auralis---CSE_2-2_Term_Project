import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmModal } from './ConfirmModal';
import {
  createPannCategory,
  createPannRule,
  createPannTag,
  deletePannCategory,
  deletePannRule,
  deletePannTag,
  exportPannMappings,
  fetchAudioSetLabels,
  fetchPannOverview,
  importPannMappings,
  resetPannMappings,
  testPannAudio,
  testPannScores,
  updatePannCategory,
  updatePannTag,
  type PannCategoryItem,
  type PannOverviewResponse,
  type PannRuleItem,
  type PannTagItem,
  type PannTestResponse,
  type SpeciesItem,
} from '@/services/admin_api';

interface PannMappingsTabProps {
  species: SpeciesItem[];
  preselectedCategory?: string | null;
  onChanged?: () => void;
}

export function PannMappingsTab({
  species,
  preselectedCategory,
  onChanged,
}: PannMappingsTabProps) {
  const [subTab, setSubTab] = useState<'tags' | 'categories' | 'rules' | 'test'>('tags');
  const [overview, setOverview] = useState<PannOverviewResponse | null>(null);
  const [audiosetLabels, setAudiosetLabels] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Tag mappings form & filter
  const [tagSearch, setTagSearch] = useState('');
  const [tagPickerQuery, setTagPickerQuery] = useState('');
  const [newTag, setNewTag] = useState('');
  const [newTagAction, setNewTagAction] = useState<'map' | 'ignore'>('map');
  const [newTagCategory, setNewTagCategory] = useState(preselectedCategory || '');
  const [newTagNote, setNewTagNote] = useState('');
  const [editingTagKey, setEditingTagKey] = useState<string | null>(null);
  const [editTagAction, setEditTagAction] = useState<'map' | 'ignore'>('map');
  const [editTagCategory, setEditTagCategory] = useState('');
  const [editTagNote, setEditTagNote] = useState('');

  // Category creation form
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatSpeciesId, setNewCatSpeciesId] = useState<number | ''>('');
  const [newCatAnimal, setNewCatAnimal] = useState(true);
  const [newCatFarm, setNewCatFarm] = useState(false);
  const [newCatIgnored, setNewCatIgnored] = useState(false);

  // Rule creation form
  const [newRuleType, setNewRuleType] = useState<'generic_suppressed' | 'suppress_if_specific'>('suppress_if_specific');
  const [newRuleLabel, setNewRuleLabel] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState('');

  // Confirmations
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'tag'; item: PannTagItem }
    | { kind: 'category'; item: PannCategoryItem }
    | { kind: 'rule'; item: PannRuleItem }
    | null
  >(null);

  // Test panel
  const [testMode, setTestMode] = useState<'scores' | 'audio'>('scores');
  const [rawScoresText, setRawScoresText] = useState(
    '{\n  "Bark": 0.72,\n  "Dog": 0.68,\n  "Animal": 0.81,\n  "Music": 0.90\n}'
  );
  const [testMinConf, setTestMinConf] = useState('0.15');
  const [testFile, setTestFile] = useState<File | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<PannTestResponse | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, lblRes] = await Promise.all([
        fetchPannOverview(),
        fetchAudioSetLabels().catch(() => ({ labels: [], count: 0 })),
      ]);
      setOverview(ov);
      setAudiosetLabels(lblRes.labels);
      if (!newTagCategory && ov.categories.length > 0) {
        setNewTagCategory(preselectedCategory || ov.categories[0].slug);
      }
      if (!newRuleCategory && ov.categories.length > 0) {
        setNewRuleCategory(ov.categories[0].slug);
      }
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load PANN mappings.',
      });
    } finally {
      setLoading(false);
    }
  }, [preselectedCategory]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (preselectedCategory) {
      setNewTagCategory(preselectedCategory);
      setSubTab('tags');
    }
  }, [preselectedCategory]);

  const filteredAudiosetChoices = useMemo(() => {
    const q = tagPickerQuery.toLowerCase().trim();
    const list = q
      ? audiosetLabels.filter((l) => l.toLowerCase().includes(q))
      : audiosetLabels;
    return list.slice(0, 60);
  }, [audiosetLabels, tagPickerQuery]);

  const filteredTags = useMemo(() => {
    if (!overview) return [];
    const q = tagSearch.toLowerCase().trim();
    if (!q) return overview.tags;
    return overview.tags.filter(
      (t) =>
        t.tag.toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q) ||
        t.action.toLowerCase().includes(q)
    );
  }, [overview, tagSearch]);

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!newTag.trim()) {
      setBanner({ type: 'err', text: 'Select or enter an AudioSet tag.' });
      return;
    }
    try {
      await createPannTag({
        tag: newTag.trim(),
        action: newTagAction,
        category: newTagAction === 'map' ? newTagCategory : null,
        note: newTagNote.trim() || null,
      });
      setNewTag('');
      setTagPickerQuery('');
      setNewTagNote('');
      setBanner({ type: 'ok', text: `Saved mapping for '${newTag.trim()}'.` });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add tag.' });
    }
  };

  const handleSaveEditTag = async (tag: string) => {
    setBanner(null);
    try {
      await updatePannTag(tag, {
        action: editTagAction,
        category: editTagAction === 'map' ? editTagCategory : null,
        note: editTagNote.trim() || null,
      });
      setEditingTagKey(null);
      setBanner({ type: 'ok', text: `Updated tag '${tag}'.` });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed updating tag.' });
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await createPannCategory({
        slug: newCatSlug.trim(),
        species_id: newCatSpeciesId === '' ? null : Number(newCatSpeciesId),
        is_animal: newCatAnimal,
        is_farm_specific: newCatFarm,
        is_ignored: newCatIgnored,
      });
      setNewCatSlug('');
      setBanner({ type: 'ok', text: `Created category '${newCatSlug.trim()}'.` });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed creating category.',
      });
    }
  };

  const handleToggleCatFlag = async (
    cat: PannCategoryItem,
    field: 'is_animal' | 'is_farm_specific' | 'is_ignored'
  ) => {
    setBanner(null);
    try {
      await updatePannCategory(cat.slug, { [field]: !cat[field] });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed updating category.',
      });
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await createPannRule({
        rule_type: newRuleType,
        label: newRuleLabel.trim(),
        category: newRuleType === 'suppress_if_specific' ? newRuleCategory : null,
      });
      setNewRuleLabel('');
      setBanner({ type: 'ok', text: 'Added suppression rule.' });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed adding rule.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBanner(null);
    try {
      if (deleteTarget.kind === 'tag') {
        await deletePannTag(deleteTarget.item.tag);
      } else if (deleteTarget.kind === 'category') {
        await deletePannCategory(deleteTarget.item.slug);
      } else {
        await deletePannRule(deleteTarget.item.id);
      }
      setDeleteTarget(null);
      setBanner({ type: 'ok', text: 'Deleted successfully.' });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setDeleteTarget(null);
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
    }
  };

  const handleExport = async () => {
    try {
      const data = await exportPannMappings();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pann_mappings_v${overview?.version ?? 0}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await importPannMappings(parsed);
      setBanner({ type: 'ok', text: 'Imported PANN mappings successfully.' });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Import failed (invalid JSON or mapping).',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setBanner(null);
    try {
      const res = await resetPannMappings();
      setConfirmReset(false);
      setBanner({ type: 'ok', text: res.message });
      loadAll();
      onChanged?.();
    } catch (err: unknown) {
      setConfirmReset(false);
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Reset failed.' });
    } finally {
      setResetting(false);
    }
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setBanner(null);
    setTestResult(null);
    try {
      if (testMode === 'scores') {
        const parsed = JSON.parse(rawScoresText);
        const res = await testPannScores({
          raw_scores: parsed,
          min_confidence: Number(testMinConf) || 0.15,
        });
        setTestResult(res);
      } else {
        if (!testFile) {
          setBanner({ type: 'err', text: 'Select an audio file to test.' });
          setTesting(false);
          return;
        }
        const fd = new FormData();
        fd.append('sample', testFile);
        fd.append('min_confidence', testMinConf || '0.15');
        const res = await testPannAudio(fd);
        setTestResult(res);
      }
    } catch (err: unknown) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Test execution failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="bg-[#091f16]/90 border border-emerald-500/20 rounded-3xl p-6 sm:p-7 shadow-xl backdrop-blur-xl flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-emerald-500/15">
        <div>
          <h2 className="text-lg font-bold font-['Space_Grotesk'] text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-emerald-400" />
            PANN AudioSet Tag Mappings {overview ? `(v${overview.version})` : ''}
          </h2>
          <p className="text-xs text-emerald-200/60 mt-0.5 font-light">
            Configure AudioSet tag mappings, target categories, and suppression rules stored in Neon
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExport}
            className="rounded-full border-emerald-500/30 bg-[#0b241a]/60 text-emerald-200 text-xs gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </Button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            onChange={handleImportFile}
            className="hidden"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => importInputRef.current?.click()}
            className="rounded-full border-emerald-500/30 bg-[#0b241a]/60 text-emerald-200 text-xs gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmReset(true)}
            className="rounded-full border-amber-500/30 bg-amber-950/20 text-amber-200 text-xs gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Defaults
          </Button>
        </div>
      </div>

      {/* Unmapped species notice */}
      {overview && overview.species_without_tags.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Species with no mapped PANN tags: </span>
            {overview.species_without_tags.map((s) => `${s.name} (${s.slug})`).join(', ')}.
          </div>
        </div>
      )}

      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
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

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-emerald-500/15 pb-2">
        {[
          { id: 'tags', label: `Tag Mappings (${overview?.tags.length ?? 0})` },
          { id: 'categories', label: `Categories (${overview?.categories.length ?? 0})` },
          { id: 'rules', label: `Suppression Rules (${overview?.rules.length ?? 0})` },
          { id: 'test', label: 'Test Mapping' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              subTab === t.id
                ? 'bg-emerald-400 text-emerald-950'
                : 'text-zinc-300 hover:text-white hover:bg-emerald-900/30'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading || !overview ? (
        <div className="py-12 text-center text-xs text-zinc-400">Loading PANN mapping configuration...</div>
      ) : (
        <>
          {/* SUB-TAB 1: TAG MAPPINGS */}
          {subTab === 'tags' && (
            <div className="flex flex-col gap-5">
              <form
                onSubmit={handleAddTag}
                className="p-4 rounded-2xl bg-[#0b241a]/70 border border-emerald-500/20 flex flex-col gap-3"
              >
                <div className="text-xs font-semibold text-emerald-300">Add / Map AudioSet Tag</div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end">
                  <div className="flex flex-col gap-1">
                    <Label className="text-[11px] text-emerald-200/70">Search 527 AudioSet Labels</Label>
                    <Input
                      value={tagPickerQuery}
                      onChange={(e) => setTagPickerQuery(e.target.value)}
                      placeholder="Filter AudioSet labels..."
                      className="h-9 bg-[#061710]/80 border-emerald-500/25 text-white text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="text-[11px] text-emerald-200/70">Selected AudioSet Tag *</Label>
                    <select
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      className="h-9 px-2.5 bg-[#061710]/80 border border-emerald-500/25 text-white text-xs rounded-xl"
                    >
                      <option value="" className="bg-[#091f16]">Choose tag ({filteredAudiosetChoices.length} shown)...</option>
                      {filteredAudiosetChoices.map((lbl) => (
                        <option key={lbl} value={lbl} className="bg-[#091f16]">
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="text-[11px] text-emerald-200/70">Action &amp; Category</Label>
                    <div className="flex gap-1.5">
                      <select
                        value={newTagAction}
                        onChange={(e) => setNewTagAction(e.target.value as 'map' | 'ignore')}
                        className="h-9 px-2 bg-[#061710]/80 border border-emerald-500/25 text-white text-xs rounded-xl"
                      >
                        <option value="map" className="bg-[#091f16]">map</option>
                        <option value="ignore" className="bg-[#091f16]">ignore</option>
                      </select>
                      {newTagAction === 'map' && (
                        <select
                          value={newTagCategory}
                          onChange={(e) => setNewTagCategory(e.target.value)}
                          className="h-9 px-2 flex-1 bg-[#061710]/80 border border-emerald-500/25 text-white text-xs rounded-xl"
                        >
                          {overview.categories.map((c) => (
                            <option key={c.slug} value={c.slug} className="bg-[#091f16]">
                              {c.slug}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={newTagNote}
                      onChange={(e) => setNewTagNote(e.target.value)}
                      placeholder="Optional note..."
                      className="h-9 bg-[#061710]/80 border-emerald-500/25 text-white text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      className="h-9 px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      Add
                    </Button>
                  </div>
                </div>
              </form>

              <div className="relative max-w-sm">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-emerald-400/60" />
                <Input
                  value={tagSearch}
                  onChange={(e) => setTagSearch(e.target.value)}
                  placeholder="Filter current mappings..."
                  className="pl-9 h-9 bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs rounded-xl"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-emerald-500/15 text-emerald-200/60 font-mono uppercase text-[11px]">
                      <th className="py-2.5 px-3">AudioSet Tag (casefolded)</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Target Category</th>
                      <th className="py-2.5 px-3">Note</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-500/10">
                    {filteredTags.map((t) => {
                      const isEditing = editingTagKey === t.tag;
                      return (
                        <tr key={t.tag} className="hover:bg-emerald-500/5">
                          <td className="py-2.5 px-3 font-mono text-white">{t.tag}</td>
                          <td className="py-2.5 px-3">
                            {isEditing ? (
                              <select
                                value={editTagAction}
                                onChange={(e) => setEditTagAction(e.target.value as 'map' | 'ignore')}
                                className="h-7 px-2 bg-[#061710] border border-emerald-500/30 rounded text-xs text-white"
                              >
                                <option value="map">map</option>
                                <option value="ignore">ignore</option>
                              </select>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                                  t.action === 'ignore'
                                    ? 'bg-red-500/15 border border-red-400/30 text-red-300'
                                    : 'bg-emerald-500/15 border border-emerald-400/30 text-emerald-300'
                                }`}
                              >
                                {t.action}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-emerald-300">
                            {isEditing ? (
                              editTagAction === 'map' ? (
                                <select
                                  value={editTagCategory}
                                  onChange={(e) => setEditTagCategory(e.target.value)}
                                  className="h-7 px-2 bg-[#061710] border border-emerald-500/30 rounded text-xs text-white"
                                >
                                  {overview.categories.map((c) => (
                                    <option key={c.slug} value={c.slug}>{c.slug}</option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-zinc-500">—</span>
                              )
                            ) : (
                              t.category || '—'
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-400">
                            {isEditing ? (
                              <Input
                                value={editTagNote}
                                onChange={(e) => setEditTagNote(e.target.value)}
                                className="h-7 bg-[#061710] border-emerald-500/30 text-xs text-white"
                              />
                            ) : (
                              t.note || '—'
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => handleSaveEditTag(t.tag)}
                                  className="h-7 px-2.5 rounded bg-emerald-400 text-emerald-950 text-[11px] font-semibold cursor-pointer"
                                >
                                  Save
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setEditingTagKey(null)}
                                  className="h-7 px-2 rounded border-emerald-500/30 text-zinc-300 text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <div className="inline-flex gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditingTagKey(t.tag);
                                    setEditTagAction(t.action);
                                    setEditTagCategory(t.category || overview.categories[0]?.slug || '');
                                    setEditTagNote(t.note || '');
                                  }}
                                  className="h-7 px-2.5 rounded border-emerald-500/25 bg-[#0b241a]/60 text-emerald-300 text-[11px] cursor-pointer"
                                >
                                  Edit
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setDeleteTarget({ kind: 'tag', item: t })}
                                  className="h-7 px-2 rounded border-red-500/25 bg-red-950/20 text-red-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 2: CATEGORIES */}
          {subTab === 'categories' && (
            <div className="flex flex-col gap-5">
              <form
                onSubmit={handleAddCategory}
                className="p-4 rounded-2xl bg-[#0b241a]/70 border border-emerald-500/20 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
              >
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-emerald-200/70">Category Slug *</Label>
                  <Input
                    value={newCatSlug}
                    onChange={(e) => setNewCatSlug(e.target.value.toLowerCase())}
                    placeholder="e.g. hornbill"
                    className="h-9 bg-[#061710]/80 border-emerald-500/25 text-white text-xs font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-emerald-200/70">Linked Species (optional)</Label>
                  <select
                    value={newCatSpeciesId}
                    onChange={(e) => setNewCatSpeciesId(e.target.value ? Number(e.target.value) : '')}
                    className="h-9 px-2 bg-[#061710]/80 border border-emerald-500/25 text-white text-xs rounded-xl"
                  >
                    <option value="" className="bg-[#091f16]">None (group)</option>
                    {species.map((sp) => (
                      <option key={sp.id} value={sp.id} className="bg-[#091f16]">{sp.slug}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-3 text-xs text-zinc-200 pb-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={newCatAnimal} onChange={(e) => setNewCatAnimal(e.target.checked)} className="accent-emerald-400" />
                    is_animal
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={newCatFarm} onChange={(e) => setNewCatFarm(e.target.checked)} className="accent-emerald-400" />
                    is_farm_specific
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={newCatIgnored} onChange={(e) => setNewCatIgnored(e.target.checked)} className="accent-emerald-400" />
                    is_ignored
                  </label>
                </div>
                <Button
                  type="submit"
                  size="sm"
                  className="h-9 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add Category
                </Button>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-emerald-500/15 text-emerald-200/60 font-mono uppercase text-[11px]">
                      <th className="py-2.5 px-3">Slug</th>
                      <th className="py-2.5 px-3">Linked Species</th>
                      <th className="py-2.5 px-3">Mapped Tags</th>
                      <th className="py-2.5 px-3">is_animal</th>
                      <th className="py-2.5 px-3">is_farm_specific</th>
                      <th className="py-2.5 px-3">is_ignored</th>
                      <th className="py-2.5 px-3 text-right">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-500/10">
                    {overview.categories.map((c) => (
                      <tr key={c.slug} className="hover:bg-emerald-500/5">
                        <td className="py-2.5 px-3 font-mono font-semibold text-emerald-300">{c.slug}</td>
                        <td className="py-2.5 px-3 font-mono text-zinc-300">{c.species_slug || '—'}</td>
                        <td className="py-2.5 px-3 font-mono text-white">{c.tag_count}</td>
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            checked={c.is_animal}
                            onChange={() => handleToggleCatFlag(c, 'is_animal')}
                            className="accent-emerald-400 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            checked={c.is_farm_specific}
                            onChange={() => handleToggleCatFlag(c, 'is_farm_specific')}
                            className="accent-emerald-400 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            checked={c.is_ignored}
                            onChange={() => handleToggleCatFlag(c, 'is_ignored')}
                            className="accent-amber-400 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setDeleteTarget({ kind: 'category', item: c })}
                            className="h-7 px-2 rounded border-red-500/25 bg-red-950/20 text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 3: SUPPRESSION RULES */}
          {subTab === 'rules' && (
            <div className="flex flex-col gap-5">
              <form
                onSubmit={handleAddRule}
                className="p-4 rounded-2xl bg-[#0b241a]/70 border border-emerald-500/20 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-emerald-200/70">Rule Type</Label>
                  <select
                    value={newRuleType}
                    onChange={(e) =>
                      setNewRuleType(e.target.value as 'generic_suppressed' | 'suppress_if_specific')
                    }
                    className="h-9 px-2 bg-[#061710]/80 border border-emerald-500/25 text-white text-xs rounded-xl"
                  >
                    <option value="suppress_if_specific" className="bg-[#091f16]">suppress_if_specific</option>
                    <option value="generic_suppressed" className="bg-[#091f16]">generic_suppressed</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-emerald-200/70">Broad Label (AudioSet or Category)</Label>
                  <Input
                    value={newRuleLabel}
                    onChange={(e) => setNewRuleLabel(e.target.value)}
                    list="audioset-labels-datalist"
                    placeholder="e.g. bird or canidae"
                    className="h-9 bg-[#061710]/80 border-emerald-500/25 text-white text-xs"
                  />
                  <datalist id="audioset-labels-datalist">
                    {audiosetLabels.map((l) => (
                      <option key={l} value={l} />
                    ))}
                  </datalist>
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-emerald-200/70">Specific Category (when suppress_if_specific)</Label>
                  <select
                    value={newRuleCategory}
                    disabled={newRuleType === 'generic_suppressed'}
                    onChange={(e) => setNewRuleCategory(e.target.value)}
                    className="h-9 px-2 bg-[#061710]/80 border border-emerald-500/25 text-white text-xs rounded-xl disabled:opacity-40"
                  >
                    {overview.categories.map((c) => (
                      <option key={c.slug} value={c.slug} className="bg-[#091f16]">{c.slug}</option>
                    ))}
                  </select>
                </div>
                <Button
                  type="submit"
                  size="sm"
                  className="h-9 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add Rule
                </Button>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-emerald-500/15 text-emerald-200/60 font-mono uppercase text-[11px]">
                      <th className="py-2.5 px-3">Rule Type</th>
                      <th className="py-2.5 px-3">Suppressed Broad Label</th>
                      <th className="py-2.5 px-3">Triggering Specific Category</th>
                      <th className="py-2.5 px-3 text-right">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-500/10">
                    {overview.rules.map((r) => (
                      <tr key={r.id} className="hover:bg-emerald-500/5">
                        <td className="py-2.5 px-3 font-mono text-emerald-300">{r.rule_type}</td>
                        <td className="py-2.5 px-3 font-mono text-white">{r.label}</td>
                        <td className="py-2.5 px-3 font-mono text-zinc-300">{r.category || '(any animal match)'}</td>
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setDeleteTarget({ kind: 'rule', item: r })}
                            className="h-7 px-2 rounded border-red-500/25 bg-red-950/20 text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 4: TEST PANEL */}
          {subTab === 'test' && (
            <div className="flex flex-col gap-5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTestMode('scores')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    testMode === 'scores'
                      ? 'bg-emerald-500/25 border border-emerald-400/40 text-emerald-200'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Paste Raw Tag Scores (JSON)
                </button>
                <button
                  type="button"
                  onClick={() => setTestMode('audio')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    testMode === 'audio'
                      ? 'bg-emerald-500/25 border border-emerald-400/40 text-emerald-200'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Upload Audio Clip (Run PANN)
                </button>
              </div>

              <form onSubmit={handleRunTest} className="flex flex-col gap-3">
                {testMode === 'scores' ? (
                  <Textarea
                    value={rawScoresText}
                    onChange={(e) => setRawScoresText(e.target.value)}
                    rows={6}
                    className="bg-[#061710]/80 border-emerald-500/25 text-white text-xs font-mono"
                  />
                ) : (
                  <Input
                    type="file"
                    accept=".wav,.flac,.mp3,.ogg,.m4a"
                    onChange={(e) => setTestFile(e.target.files?.[0] || null)}
                    className="bg-[#0b241a]/80 border-emerald-500/25 text-xs text-zinc-200"
                  />
                )}

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs text-emerald-200">Min Confidence</Label>
                    <Input
                      value={testMinConf}
                      onChange={(e) => setTestMinConf(e.target.value)}
                      className="w-24 h-9 bg-[#0b241a]/80 border-emerald-500/25 text-white text-xs font-mono"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={testing}
                    className="rounded-full bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-semibold text-xs px-5 gap-1.5 cursor-pointer"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    {testing ? 'Running...' : 'Run Mapping Test'}
                  </Button>
                </div>
              </form>

              {testResult && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-[#061710]/80 border border-emerald-500/15">
                    <div className="text-xs font-semibold text-zinc-300 mb-2">
                      Raw Top AudioSet Tags
                    </div>
                    <div className="space-y-1.5 text-xs font-mono">
                      {testResult.raw_top_tags.map((item) => (
                        <div key={item.tag} className="flex justify-between">
                          <span className="text-zinc-200">{item.tag}</span>
                          <span className="text-emerald-300">{item.score.toFixed(4)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#061710]/80 border border-emerald-500/15">
                    <div className="text-xs font-semibold text-emerald-300 mb-2">
                      Mapped Output (config v{testResult.pann_mapping_version})
                    </div>
                    <div className="space-y-1.5 text-xs font-mono">
                      {(testResult.mapped_all ?? testResult.mapped).length === 0 ? (
                        <div className="text-zinc-400">No mapped or pass-through tags returned.</div>
                      ) : (
                        (testResult.mapped_all ?? testResult.mapped).map((item) => (
                          <div key={item.category} className="flex justify-between items-center">
                            <span className="text-white">
                              {item.category}
                              {item.is_animal && (
                                <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                  animal
                                </span>
                              )}
                              {item.above_threshold === false && (
                                <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                                  below threshold
                                </span>
                              )}
                            </span>
                            <span className="text-emerald-300">{item.score.toFixed(4)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <ConfirmModal
        open={confirmReset}
        title="Reset PANN Mappings to Defaults?"
        description="This overwrites all custom PANN tag mappings, categories, and suppression rules in Neon with the defaults from pann_label_mapping.py."
        confirmLabel="Yes, Overwrite & Reset"
        destructive
        busy={resetting}
        onCancel={() => setConfirmReset(false)}
        onConfirm={handleReset}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Confirm Delete"
        description={
          deleteTarget?.kind === 'tag'
            ? `Delete mapping for AudioSet tag '${deleteTarget.item.tag}'?`
            : deleteTarget?.kind === 'category'
            ? `Delete PANN category '${deleteTarget.item.slug}'? Blocked if any tags or rules still reference it.`
            : `Delete suppression rule '${deleteTarget?.item.label}'?`
        }
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </section>
  );
}
