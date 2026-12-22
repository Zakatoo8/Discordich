import type {ReactNode} from 'react';
import Script from 'next/script';
import './styles.css';
export const metadata={title:'Universal Platform',description:'Панель управления Telegram и Discord'};
export default function RootLayout({children}:{children:ReactNode}){return <html lang="ru"><body><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />{children}</body></html>;}
