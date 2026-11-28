import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { prisma } from '@nava/db';
import { isDatabaseAvailable } from '@/lib/catalog-service';

export interface AdminEnquiryDto {
  id: string;
  enquiryNumber: string;
  name: string;
  phone: string;
  email?: string | null;
  eventType: string;
  eventDate?: string | null;
  bangleSize?: string | null;
  notes: string;
  status: 'NEW' | 'CONTACTED' | 'QUOTED' | 'ACCEPTED' | 'CONVERTED' | 'LOST';
  assignedToUserId?: string | null;
  followUpAt?: Date | string | null;
  internalNotes?: string | null;
  whatsappUrl?: string | null;
  emailSent: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// Global in-memory registry for enquiries during offline development
const globalForEnquiryRegistry = globalThis as unknown as {
  memoryEnquiries?: Map<string, AdminEnquiryDto>;
};

const memoryEnquiries =
  globalForEnquiryRegistry.memoryEnquiries ?? new Map<string, AdminEnquiryDto>();

if (process.env.NODE_ENV !== 'production') {
  globalForEnquiryRegistry.memoryEnquiries = memoryEnquiries;
}

function initializeSampleEnquiries() {
  if (memoryEnquiries.size === 0) {
    const now = new Date();
    const enq1: AdminEnquiryDto = {
      id: 'enq-001',
      enquiryNumber: 'ENQ-KDN-7801',
      name: 'Dr. Radhika Menon',
      phone: '+919845012345',
      email: 'radhika.menon@example.in',
      eventType: 'Bridal Wedding Set',
      eventDate: '15 Dec 2026',
      bangleSize: '2.4',
      notes: 'Looking for a bespoke royal bridal Kundan kada set with matching maroon velvet bangles for my wedding reception.',
      status: 'NEW',
      whatsappUrl:
        'https://wa.me/919845012345?text=Hello%20Dr.%20Radhika%20Menon%2C%20regarding%20your%20NAVA%20Creations%20enquiry%20%23ENQ-KDN-7801',
      emailSent: true,
      createdAt: new Date(now.getTime() - 3600000),
      updatedAt: new Date(now.getTime() - 3600000),
    };

    const enq2: AdminEnquiryDto = {
      id: 'enq-002',
      enquiryNumber: 'ENQ-KDN-7802',
      name: 'Sushmitha Hegde',
      phone: '+919900112233',
      email: 'sushmitha@example.in',
      eventType: 'Housewarming / Pooja',
      eventDate: '28 Nov 2026',
      bangleSize: '2.6',
      notes: 'Need 50 sets of traditional return gift bangles boxed in red brocade packaging.',
      status: 'CONTACTED',
      whatsappUrl:
        'https://wa.me/919900112233?text=Hello%20Sushmitha%20Hegde%2C%20regarding%20your%20NAVA%20Creations%20enquiry%20%23ENQ-KDN-7802',
      emailSent: false,
      createdAt: new Date(now.getTime() - 86400000),
      updatedAt: new Date(now.getTime() - 43200000),
    };

    memoryEnquiries.set(enq1.enquiryNumber, enq1);
    memoryEnquiries.set(enq2.enquiryNumber, enq2);
  }
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  initializeSampleEnquiries();

  try {
    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get('status');
    const search = (searchParams.get('search') || '').trim();
    const includeTestData = searchParams.get('includeTestData') === 'true';
    const rawPage = parseInt(searchParams.get('page') || '1', 10);
    const rawPageSize = parseInt(searchParams.get('pageSize') || '50', 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize = Number.isFinite(rawPageSize) && rawPageSize > 0 ? Math.min(100, rawPageSize) : 50;

    if (isDatabaseAvailable()) {
      try {
        const whereClause: Record<string, unknown> = {};
        if (!includeTestData) {
          whereClause.isTest = false;
          whereClause.NOT = [
            { name: { startsWith: 'zz-test-', mode: 'insensitive' } },
            { enquiryNumber: { startsWith: 'zz-test-', mode: 'insensitive' } },
          ];
        }
        if (statusFilter && statusFilter !== 'ALL') {
          whereClause.status = statusFilter;
        }
        if (search) {
          whereClause.OR = [
            { enquiryNumber: { contains: search, mode: 'insensitive' } },
            { name: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
            { companyName: { contains: search, mode: 'insensitive' } },
          ];
        }

        const [enquiries, totalCount, staffMembers] = await Promise.all([
          prisma.enquiry.findMany({
            where: whereClause,
            include: {
              sareeUploads: {
                select: {
                  id: true,
                  mimeType: true,
                  sizeBytes: true,
                  width: true,
                  height: true,
                  createdAt: true,
                },
              },
              quotes: {
                orderBy: { createdAt: 'desc' },
                take: 5,
                select: {
                  id: true,
                  quoteNumber: true,
                  accessToken: true,
                  status: true,
                  totalPaise: true,
                  validUntil: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
            skip: (page - 1) * pageSize,
            take: pageSize,
          }),
          prisma.enquiry.count({ where: whereClause }),
          prisma.user.findMany({
            where: {
              isActive: true,
              role: { in: ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR'] },
            },
            orderBy: { name: 'asc' },
            select: { id: true, name: true, role: true },
          }),
        ]);

        const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

        return NextResponse.json({
          success: true,
          enquiries,
          staffMembers,
          total: enquiries.length,
          totalCount,
          page,
          pageSize,
          totalPages,
        });
      } catch (_e) {
        // Fallback to memory
      }
    }

    let list = Array.from(memoryEnquiries.values());
    if (statusFilter) {
      list = list.filter((e) => e.status === statusFilter);
    }
    list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return NextResponse.json({
      success: true,
      enquiries: list,
      total: list.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to retrieve enquiries';
    return NextResponse.json({ error: 'Failed to retrieve enquiries', message }, { status: 500 });
  }
}
