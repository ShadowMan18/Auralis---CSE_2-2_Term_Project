import api from './ApiService';

// --- Existing User Admin Types ----------------------------------------------

export interface AdminUserData {
  user_id: number;
  user_type: 'admin' | 'client';
  name: string;
  email: string;
  date_of_birth: string | null;
  profile_picture: string | null;
}

export interface AdminStatsData {
  total_users: number;
  admin_count: number;
  client_count: number;
}

export interface AdminUsersResponse {
  users: AdminUserData[];
  stats: AdminStatsData;
}

export async function fetchAdminUsers(): Promise<AdminUsersResponse> {
  return api.request<AdminUsersResponse>('/api/admin/users', {
    method: 'GET',
  });
}

// --- Species Types & API ----------------------------------------------------

export interface SpeciesItem {
  id: number;
  slug: string;
  name: string;
  scientific_name: string | null;
  description: string | null;
  recording_count: number;
  untrained_count: number;
  mapped_pann_tags: number;
  cnn_validation_ready: boolean;
  cnn_min_recordings: number;
  has_underscore_slug: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export async function fetchSpecies(): Promise<{ species: SpeciesItem[] }> {
  return api.request('/api/admin/species', { method: 'GET' });
}

export async function createSpecies(payload: {
  slug?: string;
  name: string;
  scientific_name?: string;
  description?: string;
  create_pann_category?: boolean;
  is_animal?: boolean;
}): Promise<{ species: SpeciesItem }> {
  return api.request('/api/admin/species', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateSpecies(
  id: number,
  payload: Partial<{ slug: string; name: string; scientific_name: string | null; description: string | null }>
): Promise<{ species: SpeciesItem }> {
  return api.request(`/api/admin/species/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteSpecies(id: number): Promise<{ message: string }> {
  return api.request(`/api/admin/species/${id}`, { method: 'DELETE' });
}

// --- Recordings Types & API -------------------------------------------------

export interface RecordingItem {
  id: number;
  reference_name: string;
  species_id: number;
  species_slug: string;
  species_name: string;
  seq_no: number;
  storage_key: string;
  sha256: string;
  display_name: string;
  original_name: string;
  notes: string | null;
  source: string | null;
  license: string | null;
  location: string | null;
  recorded_at: string | null;
  duration_s: number;
  sample_rate: number;
  format: string;
  size_bytes: number;
  uploaded_by: number | null;
  uploaded_by_name: string | null;
  created_at: string | null;
  updated_at: string | null;
  cnn_trained: boolean;
  cnn_trained_at: string | null;
  cnn_model_version: string | null;
}

export interface RecordingsListResponse {
  recordings: RecordingItem[];
  pagination: {
    page: number;
    page_size: number;
    total: number;
    total_pages: number;
  };
}

export interface UploadFileResult {
  filename: string;
  status: 'created' | 'duplicate' | 'rejected';
  recording?: RecordingItem;
  message?: string;
  error?: string;
}

export interface UploadBatchResponse {
  results: UploadFileResult[];
  summary: { created: number; duplicate: number; rejected: number };
}

export interface LibraryStatsResponse {
  total_recordings: number;
  per_species: {
    species_id: number;
    slug: string;
    name: string;
    count: number;
    untrained_count: number;
  }[];
  total_duration_s: number;
  storage_bytes: number;
  untrained_count: number;
  library_version: number;
  last_updated: string | null;
  fingerprint_count: number;
  fingerprint_config: {
    version: number;
    config: Record<string, unknown>;
    updated_at: string | null;
  };
  config_matches_current: boolean;
  matcher_index: {
    loaded: boolean;
    library_version: number | null;
    recording_count: number;
    variant_entries: number;
    hash_buckets: number;
  };
}

export async function fetchRecordings(params: {
  page?: number;
  page_size?: number;
  species_id?: number | '';
  cnn_trained?: '' | 'true' | 'false';
  format?: string;
  q?: string;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
}): Promise<RecordingsListResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.page_size) query.set('page_size', String(params.page_size));
  if (params.species_id !== undefined && params.species_id !== '') {
    query.set('species_id', String(params.species_id));
  }
  if (params.cnn_trained) query.set('cnn_trained', params.cnn_trained);
  if (params.format) query.set('format', params.format);
  if (params.q) query.set('q', params.q);
  if (params.sort_by) query.set('sort_by', params.sort_by);
  if (params.sort_dir) query.set('sort_dir', params.sort_dir);

  return api.request(`/api/admin/recordings?${query.toString()}`, { method: 'GET' });
}

export async function uploadRecordings(formData: FormData): Promise<UploadBatchResponse> {
  return api.request<UploadBatchResponse>('/api/admin/recordings', {
    method: 'POST',
    body: formData,
  });
}

export async function fetchRecordingAudioBlob(recordingId: number): Promise<Blob> {
  return api.requestBlob(`/api/admin/recordings/${recordingId}/audio`);
}

export async function updateRecording(
  id: number,
  payload: Partial<{
    display_name: string;
    species_id: number;
    notes: string | null;
    source: string | null;
    license: string | null;
    location: string | null;
    recorded_at: string | null;
  }>
): Promise<{ recording: RecordingItem; warning?: string }> {
  return api.request(`/api/admin/recordings/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteRecording(
  id: number,
  force = false
): Promise<{ deleted_ids: number[]; deleted_count: number }> {
  return api.request(`/api/admin/recordings/${id}?force=${force ? 'true' : 'false'}`, {
    method: 'DELETE',
  });
}

export async function bulkDeleteRecordings(
  ids: number[],
  force = false
): Promise<{ deleted_ids: number[]; deleted_count: number }> {
  return api.request('/api/admin/recordings/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids, force }),
  });
}

export async function markCnnTrained(
  ids: number[],
  cnn_trained: boolean,
  cnn_model_version?: string
): Promise<{ updated_ids: number[]; updated_count: number; cnn_trained: boolean }> {
  return api.request('/api/admin/recordings/mark-cnn-trained', {
    method: 'POST',
    body: JSON.stringify({ ids, cnn_trained, cnn_model_version }),
  });
}

export async function fetchLibraryStats(): Promise<LibraryStatsResponse> {
  return api.request('/api/admin/library/stats', { method: 'GET' });
}

export async function rebuildFingerprints(): Promise<{
  recordings_rebuilt: number;
  fingerprint_count: number;
  fingerprint_config_version: number;
  library_version: number;
}> {
  return api.request('/api/admin/library/rebuild', {
    method: 'POST',
    body: JSON.stringify({ confirm: true }),
  });
}

// --- PANN Mappings Types & API ----------------------------------------------

export interface PannCategoryItem {
  slug: string;
  species_id: number | null;
  species_slug: string | null;
  is_animal: boolean;
  is_farm_specific: boolean;
  is_ignored: boolean;
  tag_count: number;
  updated_by: number | null;
  updated_at: string | null;
}

export interface PannTagItem {
  tag: string;
  action: 'map' | 'ignore';
  category: string | null;
  note: string | null;
  updated_by: number | null;
  updated_at: string | null;
}

export interface PannRuleItem {
  id: number;
  rule_type: 'generic_suppressed' | 'suppress_if_specific';
  label: string;
  category: string | null;
  updated_by: number | null;
  updated_at: string | null;
}

export interface PannOverviewResponse {
  version: number;
  updated_at: string | null;
  categories: PannCategoryItem[];
  tags: PannTagItem[];
  rules: PannRuleItem[];
  species_without_tags: { id: number; slug: string; name: string }[];
}

export interface PannTestResponse {
  min_confidence: number;
  pann_mapping_version: number;
  raw_top_tags: { tag: string; score: number }[];
  mapped: { category: string; score: number; is_animal: boolean; above_threshold?: boolean }[];
  mapped_all?: { category: string; score: number; is_animal: boolean; above_threshold?: boolean }[];
}

export async function fetchPannOverview(): Promise<PannOverviewResponse> {
  return api.request('/api/admin/pann', { method: 'GET' });
}

export async function fetchAudioSetLabels(): Promise<{ labels: string[]; count: number }> {
  return api.request('/api/admin/pann/labels', { method: 'GET' });
}

export async function createPannCategory(payload: {
  slug: string;
  species_id?: number | null;
  is_animal?: boolean;
  is_farm_specific?: boolean;
  is_ignored?: boolean;
}): Promise<{ category: PannCategoryItem; version: number }> {
  return api.request('/api/admin/pann/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updatePannCategory(
  slug: string,
  payload: Partial<{
    species_id: number | null;
    is_animal: boolean;
    is_farm_specific: boolean;
    is_ignored: boolean;
  }>
): Promise<{ category: PannCategoryItem; version: number }> {
  return api.request(`/api/admin/pann/categories/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deletePannCategory(slug: string): Promise<{ message: string; version: number }> {
  return api.request(`/api/admin/pann/categories/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
  });
}

export async function createPannTag(payload: {
  tag: string;
  action: 'map' | 'ignore';
  category?: string | null;
  note?: string | null;
}): Promise<{ tag_mapping: PannTagItem; version: number }> {
  return api.request('/api/admin/pann/tags', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updatePannTag(
  tag: string,
  payload: { action: 'map' | 'ignore'; category?: string | null; note?: string | null }
): Promise<{ tag_mapping: PannTagItem; version: number }> {
  return api.request(`/api/admin/pann/tags/${encodeURIComponent(tag)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deletePannTag(tag: string): Promise<{ message: string; version: number }> {
  return api.request(`/api/admin/pann/tags/${encodeURIComponent(tag)}`, {
    method: 'DELETE',
  });
}

export async function createPannRule(payload: {
  rule_type: 'generic_suppressed' | 'suppress_if_specific';
  label: string;
  category?: string | null;
}): Promise<{ rule: PannRuleItem; version: number }> {
  return api.request('/api/admin/pann/rules', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deletePannRule(id: number): Promise<{ message: string; version: number }> {
  return api.request(`/api/admin/pann/rules/${id}`, { method: 'DELETE' });
}

export async function resetPannMappings(): Promise<{ message: string; version: number }> {
  return api.request('/api/admin/pann/reset', {
    method: 'POST',
    body: JSON.stringify({ confirm: true }),
  });
}

export async function exportPannMappings(): Promise<Record<string, unknown>> {
  return api.request('/api/admin/pann/export', { method: 'GET' });
}

export async function importPannMappings(
  payload: Record<string, unknown>
): Promise<{ message: string; version: number }> {
  return api.request('/api/admin/pann/import', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function testPannScores(payload: {
  raw_scores: Record<string, number>;
  min_confidence?: number;
}): Promise<PannTestResponse> {
  return api.request('/api/admin/pann/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function testPannAudio(formData: FormData): Promise<PannTestResponse> {
  return api.request('/api/admin/pann/test', {
    method: 'POST',
    body: formData,
  });
}
