import api from './ApiService';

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
