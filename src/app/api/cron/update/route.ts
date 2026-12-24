import { NextResponse } from 'next/server';
import { EuroMillionsService } from '@/services/euroMillionsService';
import { TotolotoService } from '@/services/totolotoService';
import { EuroDreamsService } from '@/services/euroDreamsService';
import { MegaSenaService } from '@/services/megaSenaService';
import { LotofacilService } from '@/services/lotofacilService';
import { invalidateRankingCache } from '@/app/ranking/actions';
import { revalidatePath } from 'next/cache';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // Prevent caching

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const key = searchParams.get('key');
        const authHeader = request.headers.get('authorization');

        const secret = process.env.CRON_SECRET || 'secure-cron-key';

        // Check authentication (Query param or Bearer token)
        if (key !== secret && authHeader !== `Bearer ${secret}`) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Detect day of week to call the correct game service
        // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
        const day = new Date().getDay();
        const dayNames = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

        // Draw schedule:
        // Mon(1) / Thu(4) → EuroDreams
        // Tue(2) / Fri(5) → EuroMillions
        // Wed(3) / Sat(6) → Totoloto
        // Tue(2) / Thu(4) / Sat(6) → Mega-Sena
        type GameEntry = { game: string; service: () => { updateDatabase: () => Promise<boolean> } };
        const allGamesList: GameEntry[] = [
            { game: 'EuroMillions', service: () => new EuroMillionsService() },
            { game: 'Totoloto', service: () => new TotolotoService() },
            { game: 'EuroDreams', service: () => new EuroDreamsService() },
            { game: 'Mega-Sena', service: () => new MegaSenaService() },
            { game: 'Lotofácil', service: () => new LotofacilService() }
        ];

        const drawSchedule: Record<number, GameEntry[]> = {
            0: [
                { game: 'Totoloto', service: () => new TotolotoService() },
                { game: 'Mega-Sena', service: () => new MegaSenaService() },
                { game: 'Lotofácil', service: () => new LotofacilService() }
            ],
            1: [
                { game: 'EuroDreams', service: () => new EuroDreamsService() },
                { game: 'Mega-Sena', service: () => new MegaSenaService() },
                { game: 'Lotofácil', service: () => new LotofacilService() }
            ],
            2: [
                { game: 'EuroMillions', service: () => new EuroMillionsService() },
                { game: 'Mega-Sena', service: () => new MegaSenaService() },
                { game: 'Lotofácil', service: () => new LotofacilService() }
            ],
            3: [
                { game: 'Totoloto', service: () => new TotolotoService() },
                { game: 'Mega-Sena', service: () => new MegaSenaService() },
                { game: 'Lotofácil', service: () => new LotofacilService() }
            ],
            4: [
                { game: 'EuroDreams', service: () => new EuroDreamsService() },
                { game: 'Mega-Sena', service: () => new MegaSenaService() },
                { game: 'Lotofácil', service: () => new LotofacilService() }
            ],
            5: [
                { game: 'EuroMillions', service: () => new EuroMillionsService() },
                { game: 'Mega-Sena', service: () => new MegaSenaService() },
                { game: 'Lotofácil', service: () => new LotofacilService() }
            ],
            6: [
                { game: 'Totoloto', service: () => new TotolotoService() },
                { game: 'Mega-Sena', service: () => new MegaSenaService() },
                { game: 'Lotofácil', service: () => new LotofacilService() }
            ],
        };

        const checkAll = searchParams.get('all') === 'true';
        const todaySchedules = checkAll ? allGamesList : (drawSchedule[day] || []);

        if (todaySchedules.length === 0) {
            console.log(`⏭️ [Cron] ${dayNames[day]} — Nenhum sorteio hoje. A saltar.`);
            return NextResponse.json({
                success: true,
                message: `Nenhum sorteio ao ${dayNames[day]}. Cron ignorado.`,
                day: dayNames[day],
                timestamp: new Date().toISOString()
            });
        }

        console.log(`🔄 [Cron] ${dayNames[day]} — A iniciar actualização para ${todaySchedules.length} jogo(s)...`);

        const results: any[] = [];
        for (const schedule of todaySchedules) {
            console.log(`🔄 [Cron] A actualizar ${schedule.game}...`);
            try {
                const service = schedule.service();
                const hasNewDraw = await service.updateDatabase();
                results.push({ game: schedule.game, updated: hasNewDraw, success: true });
                if (hasNewDraw) {
                    console.log(`✅ [Cron] Novo sorteio detectado! ${schedule.game} actualizado.`);
                    try {
                        await invalidateRankingCache(schedule.game);
                        revalidatePath('/');
                        revalidatePath('/games');
                        revalidatePath('/ranking');
                        revalidatePath(`/ranking/${schedule.game.toLowerCase()}`);
                    } catch (cacheErr) {
                        console.warn('[Cron] Erro ao invalidar cache de ranking:', cacheErr);
                    }
                } else {
                    console.log(`ℹ️ [Cron] ${schedule.game} — Nenhum novo sorteio.`);
                }
            } catch (err: any) {
                console.error(`❌ [Cron] Falha ao actualizar ${schedule.game}:`, err);
                results.push({ game: schedule.game, updated: false, success: false, error: err.message });
            }
        }

        return NextResponse.json({
            success: true,
            results,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        console.error('❌ Cron job failed:', error);
        return NextResponse.json({
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error'
        }, { status: 500 });
    }
}
