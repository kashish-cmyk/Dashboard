import AuthGate from "./auth-gate";
import {ORIGIN} from "../lib/portfolio";
export const dynamic="force-dynamic";
export default function Page(){return <AuthGate origin={ORIGIN} configured={Boolean(ORIGIN&&process.env.SUPABASE_URL&&process.env.SUPABASE_PUBLISHABLE_KEY&&process.env.DATABASE_URL&&process.env.PORTFOLIO_ADMIN_EMAIL&&process.env.PORTFOLIO_ENCRYPTION_KEY)}/>}
