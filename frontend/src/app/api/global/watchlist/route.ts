import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ChartDrawingSchema,
  MarketRegionSchema,
  TimeframeSchema,
} from '@liquidity-intelligence/shared-types';
import { getGlobalInstrumentById } from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const UpdateWorkspaceSchema = z.object({
  selectedMarketRegion: MarketRegionSchema.optional(),
  autoMarketSwitching: z.boolean().optional(),
  selectedGlobalInstrumentId: z.string().optional(),
  addWatchlistInstrumentId: z.string().optional(),
  removeWatchlistInstrumentId: z.string().optional(),
  toggleFavoriteInstrumentId: z.string().optional(),
  addDrawing: ChartDrawingSchema.optional(),
  removeDrawingId: z.string().optional(),
  clearDrawingsFor: z
    .object({ instrumentId: z.string(), timeframe: TimeframeSchema })
    .optional(),
});

export async function GET() {
  const state = getServerState();
  return NextResponse.json({
    selectedMarketRegion: state.selectedMarketRegion,
    autoMarketSwitching: state.autoMarketSwitching,
    selectedGlobalInstrumentId: state.selectedGlobalInstrumentId,
    watchlist: state.watchlist,
    drawings: state.drawings,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'global-workspace');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateWorkspaceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  const d = parsed.data;

  if (d.selectedMarketRegion !== undefined) state.selectedMarketRegion = d.selectedMarketRegion;
  if (d.autoMarketSwitching !== undefined) state.autoMarketSwitching = d.autoMarketSwitching;
  if (d.selectedGlobalInstrumentId) {
    const inst = getGlobalInstrumentById(d.selectedGlobalInstrumentId);
    if (!inst) {
      return NextResponse.json({ error: 'Unknown instrument ID' }, { status: 400 });
    }
    state.selectedGlobalInstrumentId = inst.id;
  }

  if (d.addWatchlistInstrumentId) {
    const inst = getGlobalInstrumentById(d.addWatchlistInstrumentId);
    if (inst && !state.watchlist.some((w) => w.instrumentId === inst.id)) {
      state.watchlist.push({
        instrumentId: inst.id,
        group: inst.region,
        favorite: false,
        order: state.watchlist.length + 1,
      });
    }
  }

  if (d.removeWatchlistInstrumentId) {
    state.watchlist = state.watchlist.filter(
      (w) => w.instrumentId !== d.removeWatchlistInstrumentId,
    );
  }

  if (d.toggleFavoriteInstrumentId) {
    state.watchlist = state.watchlist.map((w) =>
      w.instrumentId === d.toggleFavoriteInstrumentId
        ? { ...w, favorite: !w.favorite }
        : w,
    );
  }

  if (d.addDrawing) {
    state.drawings = [
      ...state.drawings.filter((x) => x.id !== d.addDrawing!.id),
      d.addDrawing,
    ];
    appendAuditLog(
      'CHART_DRAWING',
      `Added ${d.addDrawing.kind} drawing (${d.addDrawing.label}) on ${d.addDrawing.instrumentId}`,
      auth.user.email,
    );
  }

  if (d.removeDrawingId) {
    state.drawings = state.drawings.filter((x) => x.id !== d.removeDrawingId);
  }

  if (d.clearDrawingsFor) {
    state.drawings = state.drawings.filter(
      (x) =>
        !(
          x.instrumentId === d.clearDrawingsFor!.instrumentId &&
          x.timeframe === d.clearDrawingsFor!.timeframe
        ),
    );
  }

  await persistServerState();

  return NextResponse.json({
    selectedMarketRegion: state.selectedMarketRegion,
    autoMarketSwitching: state.autoMarketSwitching,
    selectedGlobalInstrumentId: state.selectedGlobalInstrumentId,
    watchlist: state.watchlist,
    drawings: state.drawings,
  });
}
