import { NextRequest, NextResponse } from 'next/server';
import { SYSTEM_CATALOG } from '@/services/systems-catalog';
import {
    SUPPORTED_GAME_LIST,
    resolveGameConfig,
    getSystemCardsCacheForGame,
    GameSystemCardsCache,
} from '@/services/system-cards-cache';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const summary = searchParams.get('summary') === 'true';
        const slugParam = searchParams.get('slug')?.trim() || null;
        const gameParam = searchParams.get('game')?.trim() || null;

        const targetGames = gameParam
            ? [resolveGameConfig(gameParam)]
            : SUPPORTED_GAME_LIST;

        const targetSystems = slugParam
            ? SYSTEM_CATALOG.filter((s) => s.slug === slugParam)
            : SYSTEM_CATALOG;

        const caches: GameSystemCardsCache[] = await Promise.all(
            targetGames.map((g) => getSystemCardsCacheForGame(g.slug))
        );

        const cacheBySlug = new Map<string, GameSystemCardsCache>();
        for (const c of caches) {
            cacheBySlug.set(c.slug, c);
        }

        const systems = targetSystems.map((sys) => {
            const statsByGame: Record<string, { avgAccuracy: number; totalDraws: number; highHits: number }> = {};
            const predictionsByGame: Record<string, number[]> = {};
            const jackCyclesByGame: Record<string, any> = {};

            for (const g of targetGames) {
                const entry = cacheBySlug.get(g.slug)?.bySlug?.[sys.slug];
                statsByGame[g.slug] = entry?.stats ?? { avgAccuracy: 0, totalDraws: 0, highHits: 0 };
                if (!summary) {
                    predictionsByGame[g.slug] = entry?.prediction ?? [];
                    jackCyclesByGame[g.slug] = entry?.jackCycles ?? null;
                }
            }

            if (summary) {
                return {
                    slug: sys.slug,
                    name: sys.name,
                    dbName: sys.dbName,
                    family: sys.family,
                    familyName: sys.familyName,
                    familyIcon: sys.familyIcon,
                    description: sys.description,
                    howItCalculates: sys.howItCalculates,
                    stats: statsByGame,
                };
            }

            return {
                slug: sys.slug,
                name: sys.name,
                dbName: sys.dbName,
                family: sys.family,
                familyName: sys.familyName,
                familyIcon: sys.familyIcon,
                description: sys.description,
                howItCalculates: sys.howItCalculates,
                advice: sys.advice,
                predictions: predictionsByGame,
                stats: statsByGame,
                jackCycles: jackCyclesByGame,
            };
        });

        return NextResponse.json({
            success: true,
            systems,
        });
    } catch (error: any) {
        return NextResponse.json(
            { success: false, error: error.message || 'Erro ao carregar catálogo' },
            { status: 500 }
        );
    }
}
