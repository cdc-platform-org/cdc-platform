import { AdminRole } from './auth';

export interface DashboardStats {
  users: {
    total: number;
    pendingApproval: number;
    banned: number;
    students: number;
    clients: number;
  };
  gigs: {
    total: number;
    active: number;
    byStatus: Record<string, number>;
  };
  vacancies: {
    total: number;
    byStatus: Record<string, number>;
  };
  // Omitted by the API for non-SUPER_ADMIN tiers (money).
  volume?: {
    totalGrossAmount: number;
    totalCommissionAmount: number;
    totalNetAmount: number;
    transactionCount: number;
  };
  disputes: {
    open: number;
  };
  payouts?: {
    pending: number;
  };
  examProctoring: {
    total: number;
    inProgress: number;
    completed: number;
    flagged: number;
    flaggedLast7Days: number;
  };
}

interface ListingParticipant {
  id: string;
  name: string;
  email: string;
  role: string;
  adminRole: AdminRole | null;
}

export interface ModeratedListing {
  id: string;
  title: string;
  description: string;
  status: string;
  moderationStatus: 'approved' | 'removed';
  moderatedAt: string | null;
  moderationReason: string | null;
  postedBy: ListingParticipant;
  createdAt: string;
  listingType: 'gig' | 'vacancy';
}

export interface AdminTransaction {
  id: string;
  gig: { id: string; title: string };
  client: ListingParticipant;
  freelancer: ListingParticipant;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  currency: string;
  status: string;
  capturedAt: string;
  releasedAt: string | null;
  createdAt: string;
}

export interface AdminBogPayment {
  id: string;
  bogOrderId: string;
  user: ListingParticipant;
  purpose: 'COURSE' | 'MENTORSHIP' | 'GIG_ESCROW_FUNDING' | 'PRODUCT';
  referenceId: string;
  referenceTitle: string | null;
  amount: number;
  currency: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  promoCode: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface ManualCertificatePayload {
  studentNameKa: string;
  studentNameEn?: string;
  studentEmail: string;
  courseTitleKa: string;
  courseTitleEn?: string;
  instructorName: string;
  /** Skills and tools listed on page 2 of the certificate. */
  skills?: string[];
  /** Language of the PDF (one of the 9 platform languages); Georgian when omitted. */
  lang?: string;
  // ISO datetime string.
  issueDate: string;
}

export interface ManualCertificate {
  id: string;
  verificationCode: string;
  studentNameKa: string;
  studentNameEn: string | null;
  studentEmail: string;
  courseTitleKa: string;
  courseTitleEn: string | null;
  instructorName: string;
  skills: string[];
  issueDate: string;
  issuedByAdminId: string;
  emailSentAt: string | null;
  createdAt: string;
  emailSent: boolean;
  emailError: string | null;
}

export interface BogSettings {
  clientId: string | null;
  secretKey: string | null; // masked once set — e.g. "••••1234"
  isLiveMode: boolean;
  updatedByEmail: string | null;
  updatedAt: string;
}

export interface UpdateBogSettingsPayload {
  clientId?: string;
  secretKey?: string;
  isLiveMode?: boolean;
}

// Sensitivity/auto-publish knobs for the platform's autonomous AI agents
// (productModerationService.ts, blogAgentService.ts on the Backend).
export interface AiAutomationSettings {
  autoApproveScoreThreshold: number;
  autoApproveConfidenceThreshold: number;
  blogAutoPublish: boolean;
  updatedByEmail?: string | null;
  updatedAt?: string;
}

export interface UpdateAiAutomationSettingsPayload {
  autoApproveScoreThreshold?: number;
  autoApproveConfidenceThreshold?: number;
  blogAutoPublish?: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  adminRole: AdminRole;
  isBanned: boolean;
  createdAt: string;
}
