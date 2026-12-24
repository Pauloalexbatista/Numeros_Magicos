import { prisma } from '@/lib/prisma';
import {
    SYSTEM_CATALOG,
    UNIFIED_CYCLE_BANDS_TEMPLATE,
    JackBand,
    SystemJackCycles,
} from '@/services/systems-catalog';
import {
    isSystemMatch,
    getLiveNextPrediction,
} from '@/services/live-prediction-service';
import { getRanking } from '@/services/ranking-evaluator';

export type SupportedGameSlug =
    | 'euromillions'
    | 'totoloto'
    | 'eurodreams'
    | 'megasena'
    | 'lotofacil';

export type SupportedGameEnum =
    | 'EUROMILLIONS'
    | 'TOTOLOTO'
    | 'EURODREAMS'
    | 'MEGASENA'
    | 'LOTOFACIL';

export interface GameCacheConfig {
    slug: SupportedGameSlug;
    enum: SupportedGameEnum;
    pick: number;
    hitCol: 'num_hits_20' | 'num_hits_25' | 'num_hits_30';
    poolCut: number;
    maxPoolSize: number;
    highHitMin: number;
}

export const SUPPORTED_GAMES: Record<SupportedGameSlug, GameCacheConfig> = {
    euromillions: {
        slug: 'euromillions',
        enum: 'EUROMILLIONS',
        pick: 5,
        hitCol: 'num_hits_25',
        poolCut: 25,
        maxPoolSize: 50,
        highHitMin: 4,
    },
    totoloto: {
        slug: 'totoloto',
        enum: 'TOTOLOTO',
        pick: 5,
        hitCol: 'num_hits_25',
        poolCut: 25,
        maxPoolSize: 49,
        highHitMin: 4,
    },
    eurodreams: {
        slug: 'eurodreams',
        enum: 'EURODREAMS',
        pick: 6,
        hitCol: 'num_hits_20',
        poolCut: 20,
        maxPoolSize: 40,
        highHitMin: 5,
    },
    megasena: {
        slug: 'megasena',
        enum: 'MEGASENA',
        pick: 6,
        hitCol: 'num_hits_30',
        poolCut: 30,
        maxPoolSize: 60,
        highHitMin: 5,
    },
    lotofacil: {
        slug: 'lotofacil',
        enum: 'LOTOFACIL',
        pick: 15,
        hitCol: 'num_hits_20',
        poolCut: 20,
        maxPoolSize: 25,
        highHitMin: 14,
    },
};

export const SUPPORTED_GAME_LIST: GameCacheConfig[] = Object.values(SUPPORTED_GAMES);

export interface SystemCardStats {
    avgAccuracy: number;
    totalDraws: number;
    highHits: number;
}

export interface SystemCardEntry {
    stats: SystemCardStats;
    jackCycles: SystemJackCycles | null;
    prediction: number[];
}

export interface GameSystemCardsCache {
    game: SupportedGameEnum;
    slug: SupportedGameSlug;
    updatedAt: string;
    bySlug: Record<string, SystemCardEntry>;
}

export interface HomeSummaryData {
    game: SupportedGameEnum;
    slug: SupportedGameSlug;
    updatedAt: string;
    latestDraw: {
        id: number;
        date: string;
        numbers: string;
        stars: string;
    } | null;
    drawsUsed: number;
    topSystem: {
        systemName: string;
        avgAccuracy: number;
        totalPredictions: number;
    } | null;
    latestJackpots: Array<{
        systemName: string;
        predictedNumbers: string;
        actualNumbers: string;
        hits: number;
        draw: { date: string };
    }>;
}

const MEMORY_TTL_MS = 5 * 60 * 1000; // 5 minutos
const memoryCache = new Map<string, { expiresAt: number; data: any }>();
const inFlightPromises = new Map<string, Promise<any>>();

export function resolveGameConfig(gameSlugOrEnum?: string | null): GameCacheConfig {
    if (!gameSlugOrEnum) return SUPPORTED_GAMES.euromillions;
    const raw = gameSlugOrEnum.trim().toLowerCase();
    if (raw === 'euromilhoes' || raw === 'euromillions') return SUPPORTED_GAMES.euromillions;
    if (raw === 'totoloto') return SUPPORTED_GAMES.totoloto;
    if (raw === 'eurodreams') return SUPPORTED_GAMES.eurodreams;
    if (raw === 'megasena' || raw === 'mega-sena') return SUPPORTED_GAMES.megasena;
    if (raw === 'lotofacil') return SUPPORTED_GAMES.lotofacil;
    return SUPPORTED_GAMES.euromillions;
}

function cardsCacheKey(gameEnum: SupportedGameEnum): string {
    return `SYSTEM_CARDS_${gameEnum}`;
}

function homeCacheKey(gameEnum: SupportedGameEnum): string {
    return `HOME_SUMMARY_${gameEnum}`;
}

function getMemory<T>(key: string): T | null {
    const entry = memoryCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        memoryCache.delete(key);
        return null;
    }
    return entry.data as T;
}

function setMemory<T>(key: string, data: T): void {
    memoryCache.set(key, {
        expiresAt: Date.now() + MEMORY_TTL_MS,
        data,
    });
}

export function invalidateSystemCardsMemoryCache(game?: string): void {
    if (!game) {
        memoryCache.clear();
        return;
    }
    const cfg = resolveGameConfig(game);
    memoryCache.delete(cardsCacheKey(cfg.enum));
    memoryCache.delete(homeCacheKey(cfg.enum));
}

function isSequentialPlaceholder(arr: number[]): boolean {
    return (
        arr.length >= 5 &&
        arr[0] === 1 &&
        arr[1] === 2 &&
        arr[2] === 3 &&
        arr[3] === 4 &&
        arr[4] === 5
    );
}

function parseJsonArray(raw: string | null | undefined): number[] {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function computeJackCycles(
    hitValues: number[],
    pick: number
): SystemJackCycles {
    const totalDraws = hitValues.length;
    const jackIndices: number[] = [];

    for (let i = 0; i < totalDraws; i++) {
        if (hitValues[i] >= pick) {
            jackIndices.push(i);
        }
    }

    if (jackIndices.length === 0) {
        return {
            totalJacks: 0,
            intervalsCount: 0,
            currentDrought: totalDraws,
            exactCumCount: 0,
            exactCumPct: 0,
            avgCycle: 0,
            medianCycle: 0,
            minCycle: 0,
            maxCycle: 0,
            bands: [],
        };
    }

    const currentDrought = (totalDraws - 1) - jackIndices[jackIndices.length - 1];

    const intervals: number[] = [];
    intervals.push(jackIndices[0] + 1);
    for (let i = 1; i < jackIndices.length; i++) {
        intervals.push(jackIndices[i] - jackIndices[i - 1]);
    }
    intervals.sort((a, b) => a - b);

    const n = intervals.length;
    const sum = intervals.reduce((acc, v) => acc + v, 0);
    const avgCycle = Number((sum / n).toFixed(1));
    const medianCycle =
        n % 2 === 0
            ? Math.round((intervals[n / 2 - 1] + intervals[n / 2]) / 2)
            : intervals[Math.floor(n / 2)];
    const minCycle = intervals[0];
    const maxCycle = intervals[n - 1];

    let runningCumCount = 0;
    const bands: JackBand[] = UNIFIED_CYCLE_BANDS_TEMPLATE.map((template) => {
        const count = intervals.filter(
            (v) =>
                v >= template.min &&
                (template.max === Infinity ? true : v <= template.max)
        ).length;
        runningCumCount += count;
        const pct = n > 0 ? Number(((count / n) * 100).toFixed(1)) : 0;
        const cumPct = n > 0 ? Number(((runningCumCount / n) * 100).toFixed(1)) : 0;
        const isCurrent =
            currentDrought >= template.min &&
            (template.max === Infinity ? true : currentDrought <= template.max);

        return {
            ...template,
            count,
            pct,
            cumCount: runningCumCount,
            cumPct,
            isCurrent,
        };
    });

    if (currentDrought === 0 && bands.length > 0) {
        bands[0].isCurrent = true;
    }

    const exactCumCount = intervals.filter((v) => v <= currentDrought).length;
    const exactCumPct = n > 0 ? Number(((exactCumCount / n) * 100).toFixed(1)) : 0;

    return {
        totalJacks: jackIndices.length,
        intervalsCount: n,
        currentDrought,
        exactCumCount,
        exactCumPct,
        avgCycle,
        medianCycle,
        minCycle,
        maxCycle,
        bands,
    };
}

export async function rebuildSystemCardsCacheForGame(
    gameSlugOrEnum: string
): Promise<GameSystemCardsCache> {
    const cfg = resolveGameConfig(gameSlugOrEnum);
    const key = cardsCacheKey(cfg.enum);

    // 1. Sorteios ordenados cronologicamente (leve: apenas id e date)
    const draws = await prisma.draw.findMany({
        where: { game: cfg.enum },
        select: { id: true, date: true },
        orderBy: { date: 'asc' },
    });

    const drawIndexMap = new Map<number, number>();
    draws.forEach((d, idx) => drawIndexMap.set(d.id, idx));

    // 2. Leituras leves de SystemPrediction (NUNCA selecionar a coluna `prediction`!)
    const rows = await prisma.systemPrediction.findMany({
        where: { game: cfg.enum, domain: 'NUMBERS' },
        select: {
            drawId: true,
            systemName: true,
            num_hits_20: true,
            num_hits_25: true,
            num_hits_30: true,
        },
    });

    // 3. Mapear systemName -> slug canónico (com cache por nome distinto) e deduplicar por (slug, drawId)
    const nameToCatalog = new Map<string, { slug: string; dbName: string } | null>();
    const dedupedBySlug = new Map<
        string,
        Map<number, { drawIndex: number; hits: number; isExact: boolean }>
    >();

    for (const cat of SYSTEM_CATALOG) {
        dedupedBySlug.set(cat.slug, new Map());
    }

    for (const row of rows) {
        const drawIndex = drawIndexMap.get(row.drawId);
        if (drawIndex === undefined) continue;

        let match = nameToCatalog.get(row.systemName);
        if (match === undefined) {
            // Priorizar correspondência exata antes de alias fuzzy
            const exact = SYSTEM_CATALOG.find((c) => c.dbName === row.systemName);
            const found =
                exact ||
                SYSTEM_CATALOG.find((c) => isSystemMatch(row.systemName, c.dbName)) ||
                null;
            match = found ? { slug: found.slug, dbName: found.dbName } : null;
            nameToCatalog.set(row.systemName, match);
        }

        if (!match) continue;

        const bucket = dedupedBySlug.get(match.slug);
        if (!bucket) continue;

        const isExact = row.systemName === match.dbName;
        const existing = bucket.get(row.drawId);

        if (existing && (existing.isExact || !isExact)) {
            continue;
        }

        const rawHits = row[cfg.hitCol];
        const hits = typeof rawHits === 'number' ? rawHits : (row.num_hits_25 ?? 0);

        bucket.set(row.drawId, { drawIndex, hits, isExact });
    }

    // 4. Buscar CachedPrediction em 1 query
    const cachedPreds = await prisma.cachedPrediction.findMany({
        where: { game: cfg.enum },
        select: { systemName: true, numbers: true, worstNumbers: true, updatedAt: true },
    });

    const latestDrawTime =
        draws.length > 0 ? new Date(draws[draws.length - 1].date).getTime() : 0;

    const bySlug: Record<string, SystemCardEntry> = {};

    for (const sys of SYSTEM_CATALOG) {
        const bucket = dedupedBySlug.get(sys.slug);
        const entries = bucket ? Array.from(bucket.values()) : [];
        entries.sort((a, b) => a.drawIndex - b.drawIndex);

        let stats: SystemCardStats = { avgAccuracy: 0, totalDraws: 0, highHits: 0 };
        let jackCycles: SystemJackCycles | null = null;

        if (entries.length > 0) {
            const hitValues = entries.map((e) => e.hits);
            let totalHits = 0;
            let highHits = 0;
            for (const h of hitValues) {
                totalHits += h;
                if (h >= cfg.highHitMin) {
                    highHits++;
                }
            }
            const avgAccuracy = Number(
                ((totalHits / (entries.length * cfg.pick)) * 100).toFixed(1)
            );
            stats = {
                avgAccuracy,
                totalDraws: entries.length,
                highHits,
            };
            jackCycles = computeJackCycles(hitValues, cfg.pick);
        }

        // Previsão para o próximo sorteio (CachedPrediction)
        const predMatch =
            cachedPreds.find((c) => c.systemName === sys.dbName) ||
            cachedPreds.find((c) => isSystemMatch(c.systemName, sys.dbName)) ||
            null;

        let prediction: number[] = [];
        if (predMatch) {
            const top = parseJsonArray(predMatch.numbers);
            const worst = parseJsonArray(predMatch.worstNumbers);
            const combined = [...top, ...worst].filter(
                (n) => typeof n === 'number' && n >= 1 && n <= cfg.maxPoolSize
            );
            const cacheTime = predMatch.updatedAt
                ? new Date(predMatch.updatedAt).getTime()
                : 0;
            if (
                combined.length > 0 &&
                !isSequentialPlaceholder(combined) &&
                cacheTime >= latestDrawTime
            ) {
                prediction = combined;
            }
        }

        // Fallback leve: se não existe ou está desatualizado em CachedPrediction
        if (prediction.length === 0) {
            try {
                const generated = await getLiveNextPrediction(sys.dbName, cfg.enum);
                if (
                    Array.isArray(generated) &&
                    generated.length > 0 &&
                    !isSequentialPlaceholder(generated)
                ) {
                    prediction = generated;
                }
            } catch (err) {
                console.warn(
                    `[SystemCardsCache] Falha no fallback de previsão para ${sys.dbName} (${cfg.enum}):`,
                    err
                );
            }
        }

        bySlug[sys.slug] = {
            stats,
            jackCycles,
            prediction,
        };
    }

    const payload: GameSystemCardsCache = {
        game: cfg.enum,
        slug: cfg.slug,
        updatedAt: new Date().toISOString(),
        bySlug,
    };

    await prisma.statisticsCache.upsert({
        where: { key },
        update: { data: JSON.stringify(payload) },
        create: { key, data: JSON.stringify(payload) },
    });

    setMemory(key, payload);
    return payload;
}

export async function getSystemCardsCacheForGame(
    gameSlugOrEnum: string
): Promise<GameSystemCardsCache> {
    const cfg = resolveGameConfig(gameSlugOrEnum);
    const key = cardsCacheKey(cfg.enum);

    const mem = getMemory<GameSystemCardsCache>(key);
    if (mem) return mem;

    const existingFlight = inFlightPromises.get(key);
    if (existingFlight) return existingFlight;

    const promise = (async () => {
        try {
            const row = await prisma.statisticsCache.findUnique({ where: { key } });
            if (row?.data) {
                const parsed = JSON.parse(row.data) as GameSystemCardsCache;
                if (parsed && parsed.bySlug) {
                    setMemory(key, parsed);
                    return parsed;
                }
            }
        } catch (err) {
            console.warn(`[SystemCardsCache] Erro ao ler ${key} de StatisticsCache:`, err);
        }

        return await rebuildSystemCardsCacheForGame(cfg.enum);
    })();

    inFlightPromises.set(key, promise);
    try {
        return await promise;
    } finally {
        inFlightPromises.delete(key);
    }
}

export async function rebuildHomeSummaryCacheForGame(
    gameSlugOrEnum: string
): Promise<HomeSummaryData> {
    const cfg = resolveGameConfig(gameSlugOrEnum);
    const key = homeCacheKey(cfg.enum);

    const [latestDrawRow, drawsUsed, ranking, candidateJackpots] = await Promise.all([
        prisma.draw.findFirst({
            where: { game: cfg.enum },
            orderBy: { date: 'desc' },
            select: { id: true, date: true, numbers: true, stars: true },
        }),
        prisma.draw.count({ where: { game: cfg.enum } }),
        getRanking(cfg.enum),
        prisma.systemPrediction.findMany({
            where: {
                game: cfg.enum,
                domain: 'NUMBERS',
                [cfg.hitCol]: cfg.pick,
                draw: { game: cfg.enum },
            },
            include: { draw: true },
            orderBy: { draw: { date: 'desc' } },
            take: 20,
        }),
    ]);

    const validRanking = (ranking || []).filter(
        (r: any) =>
            !String(r.systemName).includes('Random Forest') &&
            !String(r.systemName).includes('ML Classifier')
    );
    const topItem = validRanking.length > 0 ? validRanking[0] : null;
    const topSystem = topItem
        ? {
              systemName: topItem.systemName,
              avgAccuracy: topItem.avgAccuracy,
              totalPredictions: topItem.totalPredictions,
          }
        : null;

    const latestJackpots: HomeSummaryData['latestJackpots'] = [];
    for (const j of candidateJackpots) {
        if (!j.draw || !j.draw.numbers || !j.prediction) continue;
        if (j.draw.game !== cfg.enum) continue;
        if (
            j.systemName.includes('Random Forest') ||
            j.systemName.includes('ML Classifier')
        ) {
            continue;
        }

        const actual = parseJsonArray(j.draw.numbers);
        const pred = parseJsonArray(j.prediction);
        if (pred.length !== cfg.maxPoolSize || pred.some((n) => n > cfg.maxPoolSize)) {
            continue;
        }

        const suggested = pred.slice(0, cfg.poolCut);
        const realHits = actual.filter((n) => suggested.includes(n)).length;

        if (realHits === cfg.pick) {
            latestJackpots.push({
                systemName: j.systemName,
                predictedNumbers: j.prediction,
                actualNumbers: j.draw.numbers,
                hits: cfg.pick,
                draw: {
                    date: new Date(j.draw.date).toISOString(),
                },
            });
            if (latestJackpots.length >= 3) break;
        }
    }

    const payload: HomeSummaryData = {
        game: cfg.enum,
        slug: cfg.slug,
        updatedAt: new Date().toISOString(),
        latestDraw: latestDrawRow
            ? {
                  id: latestDrawRow.id,
                  date: new Date(latestDrawRow.date).toISOString(),
                  numbers: latestDrawRow.numbers,
                  stars: latestDrawRow.stars,
              }
            : null,
        drawsUsed,
        topSystem,
        latestJackpots,
    };

    await prisma.statisticsCache.upsert({
        where: { key },
        update: { data: JSON.stringify(payload) },
        create: { key, data: JSON.stringify(payload) },
    });

    setMemory(key, payload);
    return payload;
}

export async function getHomeSummaryForGame(
    gameSlugOrEnum: string
): Promise<HomeSummaryData> {
    const cfg = resolveGameConfig(gameSlugOrEnum);
    const key = homeCacheKey(cfg.enum);

    const mem = getMemory<HomeSummaryData>(key);
    if (mem) return mem;

    const existingFlight = inFlightPromises.get(key);
    if (existingFlight) return existingFlight;

    const promise = (async () => {
        try {
            const row = await prisma.statisticsCache.findUnique({ where: { key } });
            if (row?.data) {
                const parsed = JSON.parse(row.data) as HomeSummaryData;
                if (parsed && 'drawsUsed' in parsed) {
                    setMemory(key, parsed);
                    return parsed;
                }
            }
        } catch (err) {
            console.warn(`[HomeSummaryCache] Erro ao ler ${key} de StatisticsCache:`, err);
        }

        return await rebuildHomeSummaryCacheForGame(cfg.enum);
    })();

    inFlightPromises.set(key, promise);
    try {
        return await promise;
    } finally {
        inFlightPromises.delete(key);
    }
}

export async function rebuildGameDisplayCaches(gameSlugOrEnum: string): Promise<void> {
    const cfg = resolveGameConfig(gameSlugOrEnum);
    try {
        await rebuildSystemCardsCacheForGame(cfg.enum);
    } catch (err) {
        console.error(`[DisplayCache] Falha ao reconstruir SYSTEM_CARDS_${cfg.enum}:`, err);
    }
    try {
        await rebuildHomeSummaryCacheForGame(cfg.enum);
    } catch (err) {
        console.error(`[DisplayCache] Falha ao reconstruir HOME_SUMMARY_${cfg.enum}:`, err);
    }
}
