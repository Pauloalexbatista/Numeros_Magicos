'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import AdBanner from './AdBanner';
import { type AdConfig, isValidAdSlot } from '@/config/ads';

interface AdLayoutWrapperProps {
    children: React.ReactNode;
    adConfig?: AdConfig;
}

const EXCLUDED_PREFIXES = [
    '/login',
    '/register',
    '/auth',
    '/forgot-password',
    '/reset-password',
    '/verify-email',
    '/admin',
    '/setup-admin',
    '/access-denied',
    '/debug-db',
];

const WIDE_DESKTOP_QUERY = '(min-width: 1760px)';

export default function AdLayoutWrapper({ children, adConfig }: AdLayoutWrapperProps) {
    const pathname = usePathname();
    const [isWideDesktop, setIsWideDesktop] = useState<boolean | null>(null);

    useEffect(() => {
        const mediaQuery = window.matchMedia(WIDE_DESKTOP_QUERY);
        const updateMatch = () => setIsWideDesktop(mediaQuery.matches);

        updateMatch();
        mediaQuery.addEventListener('change', updateMatch);
        return () => mediaQuery.removeEventListener('change', updateMatch);
    }, []);

    const isExcluded = EXCLUDED_PREFIXES.some((prefix) => pathname?.startsWith(prefix));
    if (isExcluded) {
        return <>{children}</>;
    }

    const clientId = adConfig?.clientId;
    const slots = adConfig?.slots ?? { left: '', right: '', top: '', bottom: '' };
    const isDev = process.env.NODE_ENV === 'development';

    const showLeft = isWideDesktop === true && (isValidAdSlot(slots.left) || isDev);
    const showRight = isWideDesktop === true && (isValidAdSlot(slots.right) || isDev);
    const showTop = isWideDesktop === false && (isValidAdSlot(slots.top) || isDev);
    const showBottom = isWideDesktop !== null && (isValidAdSlot(slots.bottom) || isDev);

    return (
        <div className="flex w-full justify-center flex-1">
            {/* Coluna Esquerda (Desktop >= 1760px, sem sobrepor conteúdo nem rodapé) */}
            {showLeft && (
                <aside
                    aria-label="Publicidade lateral esquerda"
                    className="w-[176px] shrink-0 flex justify-end pr-4 pt-6 pb-8"
                >
                    <div className="sticky top-20 self-start">
                        <AdBanner
                            clientId={clientId}
                            slot={slots.left}
                            format="skyscraper"
                            label="Publicidade"
                        />
                    </div>
                </aside>
            )}

            <main className="w-full max-w-[1400px] min-w-0 relative z-10 flex-1 flex flex-col">
                {/* Banner Horizontal Topo (Telemóvel, tablet e portáteis < 1760px) */}
                {showTop && (
                    <div className="w-full px-0 sm:px-4 pt-3 flex justify-center">
                        <AdBanner
                            clientId={clientId}
                            slot={slots.top}
                            format="horizontal-compact"
                            label="Publicidade"
                        />
                    </div>
                )}

                <div className="flex-1">{children}</div>

                {/* Banner Horizontal Rodapé (Discreto antes do rodapé legal) */}
                {showBottom && (
                    <div className="w-full px-0 sm:px-4 pt-4 pb-6 flex justify-center">
                        <AdBanner
                            clientId={clientId}
                            slot={slots.bottom}
                            format="horizontal"
                            label="Publicidade"
                        />
                    </div>
                )}
            </main>

            {/* Coluna Direita (Desktop >= 1760px, sem sobrepor conteúdo nem rodapé) */}
            {showRight && (
                <aside
                    aria-label="Publicidade lateral direita"
                    className="w-[176px] shrink-0 flex justify-start pl-4 pt-6 pb-8"
                >
                    <div className="sticky top-20 self-start">
                        <AdBanner
                            clientId={clientId}
                            slot={slots.right}
                            format="skyscraper"
                            label="Publicidade"
                        />
                    </div>
                </aside>
            )}
        </div>
    );
}
