import AuthGate from "./auth-gate";
import {ORIGIN} from "../lib/portfolio";
export const dynamic="force-dynamic";
export default function Page(){return <AuthGate backendUrl={process.env.AMPLIFY_BACKEND_URL||""} publishableKey={process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY||""} origin={ORIGIN}/>}
