import type {Metadata} from "next";
import "./globals.css";
export const metadata:Metadata={title:"Dashamlav Wallet | Portfolio",description:"Private portfolio monitoring and trade documentation",icons:{icon:"/brand/logo.webp"},robots:{index:false,follow:false}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
