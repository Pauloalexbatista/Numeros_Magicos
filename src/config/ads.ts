export interface AdSlots {
  left: string;
  right: string;
  top: string;
  bottom: string;
}

export interface AdConfig {
  clientId: string;
  slots: AdSlots;
}

export function isValidAdSlot(slot?: string): boolean {
  return Boolean(slot && /^\d+$/.test(slot.trim()));
}

/**
 * Reads Google AdSense configuration on the server at request time.
 * Supports non-NEXT_PUBLIC_ variables so Docker/Coolify runtime env vars
 * take effect immediately without rebuilding the image, while keeping
 * compatibility with existing NEXT_PUBLIC_ADSENSE_* variables.
 */
export function getAdConfig(): AdConfig {
  const clientId = (
    process.env.ADSENSE_CLIENT_ID ||
    process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ||
    'ca-pub-9370511080311319'
  ).trim();

  return {
    clientId,
    slots: {
      left: (
        process.env.ADSENSE_SLOT_LEFT ||
        process.env.NEXT_PUBLIC_ADSENSE_SLOT_LEFT ||
        '5178691829'
      ).trim(),
      right: (
        process.env.ADSENSE_SLOT_RIGHT ||
        process.env.NEXT_PUBLIC_ADSENSE_SLOT_RIGHT ||
        '6743054933'
      ).trim(),
      top: (
        process.env.ADSENSE_SLOT_TOP ||
        process.env.NEXT_PUBLIC_ADSENSE_SLOT_TOP ||
        process.env.NEXT_PUBLIC_ADSENSE_SLOT_MOBILE_TOP ||
        '7864564914'
      ).trim(),
      bottom: (
        process.env.ADSENSE_SLOT_BOTTOM ||
        process.env.NEXT_PUBLIC_ADSENSE_SLOT_BOTTOM ||
        process.env.NEXT_PUBLIC_ADSENSE_SLOT_MOBILE_BOTTOM ||
        '8215918702'
      ).trim(),
    },
  };
}
