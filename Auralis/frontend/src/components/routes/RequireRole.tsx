import { useAuth } from "@/context/AuthContext";
import { Navigate, Outlet } from "react-router-dom";

export function RequireRole({ allowed }: { allowed: string[] }) {
    const { user } = useAuth();
    const hasAccess = user && allowed.includes(user.user_type);

    if (!hasAccess) {
        if (user?.user_type === 'admin' && !allowed.includes('admin')) {
            return <Navigate to='/admin/dashboard' replace />;
        }
        return <Navigate to='/unauthorized' replace />;
    }
    return <Outlet />;
}