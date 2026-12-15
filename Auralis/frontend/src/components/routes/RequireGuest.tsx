import { useAuth } from "@/context/AuthContext";
import { Navigate, Outlet } from "react-router-dom";
import { Spinner } from "../ui/spinner";

export function RequireGuest() {
    const { user, loading } = useAuth();

    if (loading) return <Spinner />;
    if (user) return <Navigate to={user.user_type === 'admin' ? '/admin/dashboard' : '/dashboard'} replace />;
    return <Outlet />;
}