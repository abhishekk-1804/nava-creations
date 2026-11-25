import { NextRequest, NextResponse } from 'next/server';
import { lookupLocalIndianPincode, INDIAN_STATE_NAME_TO_CODE, PincodeLookupResult } from '@/lib/pincode-lookup';
import { SettingsService } from '@/lib/settings-service';

const globalPinCache = globalThis as unknown as {
  __nava_pin_cache__?: Map<string, PincodeLookupResult>;
};

if (!globalPinCache.__nava_pin_cache__) {
  globalPinCache.__nava_pin_cache__ = new Map();
}

const pincodeCache = globalPinCache.__nava_pin_cache__;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params;
  const clean = (code || '').trim();

  if (!/^[1-9][0-9]{5}$/.test(clean)) {
    return NextResponse.json(
      { error: 'Invalid PIN code. Enter a 6-digit Indian PIN code starting with 1-9.' },
      { status: 422 }
    );
  }

  const settings = await SettingsService.getSettings();
  const baseLeadDays = settings.standardLeadTimeDays ?? 4;

  // 1. Check cache first
  const cached = pincodeCache.get(clean);
  if (cached) {
    return NextResponse.json({ success: true, ...cached });
  }

  // 2. Check deterministic local dataset first for sub-5ms speed
  const localMatch = lookupLocalIndianPincode(clean, baseLeadDays);
  if (localMatch) {
    pincodeCache.set(clean, localMatch);
    return NextResponse.json({ success: true, ...localMatch });
  }

  // 3. Optional public API lookup with strict timeout & manual-entry fallback
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const apiRes = await fetch(`https://api.postalpincode.in/pincode/${clean}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (apiRes.ok) {
      const payload = await apiRes.json();
      const postOffice = payload?.[0]?.PostOffice?.[0];
      if (postOffice?.District && postOffice?.State) {
        const stateLower = String(postOffice.State).toLowerCase();
        const mappedCode = INDIAN_STATE_NAME_TO_CODE[stateLower] || '29';
        const resolved: PincodeLookupResult = {
          pincode: clean,
          city: String(postOffice.District),
          stateCode: mappedCode,
          stateName: String(postOffice.State),
          leadTimeDays: baseLeadDays,
          source: 'postal_api',
        };
        pincodeCache.set(clean, resolved);
        return NextResponse.json({ success: true, ...resolved });
      }
    }
  } catch {
    // Graceful fallback to manual entry if external API is unreachable or slow
  }

  return NextResponse.json({
    success: true,
    pincode: clean,
    city: '',
    stateCode: '',
    stateName: '',
    leadTimeDays: baseLeadDays,
    source: 'local',
    manualEntryRequired: true,
  });
}
