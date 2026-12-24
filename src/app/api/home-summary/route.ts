import { NextRequest, NextResponse } from 'next/server';
import { getHomeSummaryForGame } from '@/services/system-cards-cache';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const game = searchParams.get('game') || 'euromillions';
        const summary = await getHomeSummaryForGame(game);
        return NextResponse.json(summary);
    } catch (error: any) {
        console.error('Error fetching home summary:', error);
        return NextResponse.json(
            { error: error?.message || 'Failed to fetch home summary' },
            { status: 500 }
        );
    }
}
