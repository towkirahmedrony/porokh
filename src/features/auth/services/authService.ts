import { supabase } from '@/shared/lib/supabase';
import { Database } from '@/shared/types/supabase';

type Profile = Database['public']['Tables']['profiles']['Row'];

type RoleRpcClient = {
  rpc(
    fn: 'get_my_role_and_permissions'
  ): Promise<{ data: unknown; error: { message?: string } | null }>;
};

/** The RPC is newer than the committed Supabase type snapshot. */
const roleRpc = supabase as unknown as RoleRpcClient;

export const authService = {
  // Supabase থেকে সরাসরি প্রোফাইল আনবে
  async getUserProfile(): Promise<Profile | null> {
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user) return null;

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (error) {
      console.error('Error fetching profile:', error);
      return null;
    }
    return data;
  },

  // Own role and permission actions in one read.
  //
  // This used to be three sequential requests (auth user, own user_roles row,
  // then the role's permissions). `get_my_role_and_permissions()` answers both
  // for the caller only — the user id comes from auth.uid() inside the
  // database, never from an argument — and keeps the old defaults: no role row
  // means "student", and an unknown role grants no permissions.
  async getRoleAndPermissions(): Promise<{ role: string; permissions: string[] }> {
    try {
      const { data, error } = await roleRpc.rpc('get_my_role_and_permissions');

      if (error) {
        console.error('Error fetching role/permissions from Supabase:', error.message ?? error);
        return { role: 'student', permissions: [] };
      }

      const row = (Array.isArray(data) ? data[0] : data) as
        | { role?: unknown; permissions?: unknown }
        | null
        | undefined;

      const role = typeof row?.role === 'string' && row.role ? row.role : 'student';
      const permissions = Array.isArray(row?.permissions)
        ? row.permissions.filter(
            (action): action is string => typeof action === 'string' && action.length > 0
          )
        : [];

      return { role, permissions };
    } catch (error) {
      console.error('Error fetching role/permissions from Supabase:', error);
      return { role: 'student', permissions: [] };
    }
  },

  // পাসওয়ার্ড রিসেট লজিক
  async resetPassword(identifier: string, redirectTo: string): Promise<void> {
    let targetEmail = identifier.trim();
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail);

    // যদি ইমেইল না হয়ে ইউজারনেম হয়, তাহলে ডাটাবেস থেকে ইমেইল বের করা
    if (!isEmail) {
      const { data, error: profileError } = await supabase
        .from('profiles')
        .select('email')
        .eq('username', targetEmail)
        .maybeSingle();

      if (profileError || !data?.email) {
        throw new Error('এই ইউজারনেম দিয়ে কোনো অ্যাকাউন্ট পাওয়া যায়নি।');
      }
      targetEmail = data.email;
    }

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(targetEmail, {
      redirectTo,
    });

    if (resetError) {
      throw new Error('পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে। সঠিক তথ্য দাও।');
    }
  }
};
