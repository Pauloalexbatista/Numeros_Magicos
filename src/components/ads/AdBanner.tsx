'use client';

import { useEffect, useRef } from 'react';
import { isValidAdSlot } from '@/config/ads';

export type AdBannerFormat = 'skyscraper' | 'vertical' | 'horizontal' | 'rectangle' | 'auto';

interface AdBannerProps {
    clientId?: string;
    slot?: string;
    format?: AdBannerFormat;
    className?: string;
    label?: string;
}

declare global {
    interface Window {
        adsbygoogle?: unknown[];
    }
}

export default function AdBanner({
    clientId,
    slot = '',
    format = 'auto',
    className = '',
    label = 'Publicidade',
}: AdBannerProps) {
    const insRef = useRef<HTMLModElement | null>(null);
    const pushedRef = useRef(false);

    const resolvedClientId = (
        clientId ||
        process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ||
        'ca-pub-9370511080311319'
    ).trim();
    const cleanSlot = slot.trim();
    const hasNumericSlot = isValidAdSlot(cleanSlot);

    useEffect(() => {
        if (!resolvedClientId || !hasNumericSlot || pushedRef.current) return;

        const insEl = insRef.current;
        if (!insEl) return;

        if (insEl.getAttribute('data-adsbygoogle-status')) {
            pushedRef.current = true;
            return;
        }

        if (insEl.offsetWidth === 0) return;

        try {
            (window.adsbygoogle = window.adsbygoogle || []).push({});
            pushedRef.current = true;
        } catch {
            // AdSense script not ready or blocked by browser adblocker
        }
    }, [resolvedClientId, cleanSlot, hasNumericSlot]);

    const placeholderSizeClasses =
        format === 'skyscraper'
            ? 'w-[160px] h-[600px]'
            : format === 'vertical'
            ? 'w-[300px] h-[600px]'
            : format === 'horizontal'
            ? 'w-full max-w-[728px] h-[90px]'
            : 'w-full max-w-[336px] h-[280px]';

    const placeholderLabel =
        format === 'skyscraper'
            ? '160×600'
            : format === 'vertical'
            ? '300×600'
            : format === 'horizontal'
            ? 'Banner Horizontal'
            : '300×250';

    if (!resolvedClientId || !hasNumericSlot) {
        if (process.env.NODE_ENV !== 'development') {
            return null;
        }

        return (
            <div
                className={`rounded-xl flex flex-col items-center justify-center text-xs gap-1 bg-surface-1/50 border border-dashed border-border/70 text-muted-foreground select-none ${placeholderSizeClasses} ${className}`}
            >
                <span className="text-[10px] uppercase tracking-widest opacity-60">{label}</span>
                <span className="text-[10px] opacity-40">{placeholderLabel}</span>
            </div>
        );
    }

    const containerClasses =
        format === 'skyscraper'
            ? 'w-[160px] flex flex-col items-center'
            : format === 'vertical'
            ? 'w-[300px] flex flex-col items-center'
            : format === 'horizontal'
            ? 'w-full max-w-[728px] flex flex-col items-center'
            : 'w-full max-w-[336px] flex flex-col items-center';

    const insStyle: React.CSSProperties =
        format === 'skyscraper'
            ? { display: 'inline-block', width: '160px', height: '600px' }
            : format === 'vertical'
            ? { display: 'inline-block', width: '300px', height: '600px' }
            : { display: 'block', width: '100%' };

    const isFixedRail = format === 'skyscraper' || format === 'vertical';

    return (
        <div className={`${containerClasses} ${className}`}>
            <span className="mb-1 text-[10px] uppercase tracking-widest text-muted-foreground/50 select-none">
                {label}
            </span>
            <ins
                key={`${format}-${cleanSlot}`}
                ref={insRef}
                className="adsbygoogle"
                style={insStyle}
                data-ad-client={resolvedClientId}
                data-ad-slot={cleanSlot}
                {...(!isFixedRail
                    ? {
                          'data-ad-format': format === 'horizontal' ? 'horizontal' : 'auto',
                          'data-full-width-responsive': 'true',
                      }
                    : {})}
            />
        </div>
    );
}
