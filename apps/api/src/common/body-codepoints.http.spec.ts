import * as http from 'http';
import { AddressInfo } from 'net';
import { Body, Controller, Get, INestApplication, Post, Query } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { ErrorFormatFilter } from './error-format.filter';
import { registerGlobalPipes } from './app-config';
import { hasIllegalQueryChars } from './query-sanitizer';
import { CreateOrderDto } from '../orders/dto/create-order.dto';
import { RATE_LIMIT_CONFIG } from './rate-limit/rate-limit.config';
import { SlidingWindowLogStore } from './rate-limit/rate-limit.store';

/**
 * Session 162: the REAL production pipe stack (registerGlobalPipes — the
 * same factory main.ts uses) over live HTTP, three shapes:
 *   1. the real CreateOrderDto — illegal body codepoints are DELETED
 *      before validation, so validators see the stripped value (an
 *      entirely-NUL `customerName` collapses into the ordinary blank
 *      400, never a driver 500, never a silent empty write);
 *   2. a DTO-less `@Body()` route — the reviews-reply sibling class:
 *      whatever arrives is echoed already-stripped;
 *   3. a `@Query()` echo — the pipe must NOT touch the query side (the
 *      session-84/87 per-site gates and their pinned oracles observe raw
 *      query values; body-only scoping is a contract, not an oversight).
 */

@Controller('cp')
class CpProbeController {
  @Post('order')
  order(@Body() dto: CreateOrderDto) {
    return dto;
  }

  @Post('raw')
  raw(@Body() body: any) {
    return { got: body ?? null };
  }

  @Get('echo')
  echo(@Query() q: any) {
    return { got: q ?? null };
  }
}

describe('write-side codepoint pipe over the real HTTP stack', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CpProbeController],
      providers: [
        { provide: RATE_LIMIT_CONFIG, useValue: { rules: {} } },
        { provide: SlidingWindowLogStore, useValue: {} },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    registerGlobalPipes(app);
    app.useGlobalFilters(new ErrorFormatFilter());
    await app.listen(0);
  });

  afterAll(async () => app.close());

  function req(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; json: any; raw: string }> {
    return new Promise((resolve, reject) => {
      const port = (app.getHttpServer().address() as AddressInfo).port;
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const r = http.request(
        { host: '127.0.0.1', port, method, path, headers },
        (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            let json: any;
            try { json = JSON.parse(raw); } catch { json = undefined; }
            resolve({ status: res.statusCode!, json, raw });
          });
        },
      );
      r.on('error', reject);
      r.end(payload);
    });
  }

  const RID = '0f9f0000-0000-4000-8000-000000000001';
  const MID = '0f9f0000-0000-4000-8000-0000000000aa';
  const CH1 = '0f9f0000-0000-4000-8000-0000000000bb';
  // CH1 with a NUL planted mid-string: stripped back to a legal UUID so
  // the @IsUUID(each:true) pin passes ONLY because the pipe ran first.
  const CH1_RAW = '0f9f0000-0000-4000-8000-0000000000\u0000bb';
  const base = () => ({
    restaurantId: RID,
    items: [{ menuItemId: MID, quantity: 2, optionChoiceIds: [CH1] }],
    customerName: 'Codepoint Tester',
    contactPhone: '081234567890',
    deliveryAddress: 'Jl. Verification 1',
  });

  it('real CreateOrderDto: illegal codepoints deleted before validation and storage', async () => {
    const body = {
      ...base(),
      customerName: 'Cod\u0000epoint\u0001 Test\u0007er',
      contactPhone: '081234567890',
      deliveryAddress: 'Jl. Test\udc00 1',
      note: 'no chili\u0000please\nmulti-line kept',
      promoCode: 'SUM\u0000MER',
      items: [{ menuItemId: MID, quantity: 2, optionChoiceIds: [CH1_RAW] }],
    };
    const res = await req('POST', '/api/cp/order', body);
    expect(res.status).toBe(201);
    expect(res.json.customerName).toBe('Codepoint Tester');
    expect(res.json.deliveryAddress).toBe('Jl. Test 1');
    expect(res.json.note).toBe('no chiliplease\nmulti-line kept');
    expect(res.json.promoCode).toBe('SUMMER');
    // strings nested in arrays at depth 3 are inside the sweep too
    expect(res.json.items[0].optionChoiceIds).toEqual([CH1]);
    for (const v of Object.values(res.json)) {
      if (typeof v === 'string') expect(hasIllegalQueryChars(v)).toBe(false);
    }
  });

  it('entirely-illegal required field collapses into the blank 400 (never a 500)', async () => {
    const res = await req('POST', '/api/cp/order', { ...base(), customerName: '\u0000\u0001' });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe('BAD_REQUEST');
    expect(res.json.error.message).toBe('Validation failed');
  });

  it('DTO-less body route is covered by the same pipe', async () => {
    const res = await req('POST', '/api/cp/raw', {
      reply: 'thanks\u0000for the feedback',
      count: 3,
      flag: true,
      deep: [{ t: 'x\u000B' }],
    });
    expect(res.status).toBe(201);
    expect(res.json.got).toEqual({
      reply: 'thanksfor the feedback',
      count: 3,
      flag: true,
      deep: [{ t: 'x' }],
    });
  });

  it('own __proto__ string key from JSON is stripped in place, no prototype write', async () => {
    // Body built manually so JSON.stringify keeps the literal key.
    const res = await req('POST', '/api/cp/raw', JSON.parse('{"__proto__":"a\\u0000b"}'));
    expect(res.status).toBe(201);
    expect(res.json.got.__proto__ ?? 'INHERITED').toBe('ab');
  });

  it('query side stays RAW: the pipe is body-scoped (session-84 oracles intact)', async () => {
    const res = await req('GET', '/api/cp/echo?q=war%00ung&surro=%ED%A0%80x');
    expect(res.status).toBe(200);
    // well-formed JSON transport (ES2019 stringify keeps lone surrogates),
    // and the query values arrive EXACTLY as the raw parser produced them.
    expect(res.json.got.q).toBe('war\u0000ung');
    // The pipe never touched the query side: whatever Node's URL decoder
    // delivered for the CESU-8 leg SURVIVED as-is — stripping it here
    // would leave a bare 'x' (first code unit 0x78). This pins the SCOPE
    // of the pipe, not the decoder's version behavior.
    expect([0xfffd, 0xd800]).toContain(res.json.got.surro.charCodeAt(0));
  });
});
