import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Application from '@/models/Application';
import { stripServerOwnedFields } from '@/lib/serverOwnedFields';
import { calculateEligibility } from '@/lib/eligibility';
import { getCrmConfig } from '@/lib/crmClient';
import { syncApplication } from '@/lib/crmSync';
import { runAfterResponse } from '@/lib/afterResponse';
import { calculateEMI } from '@/lib/emi';
import { validateDOB } from '@/lib/dobValidation';
import { validateForCrm } from '@/lib/crmRules';

// LOS has no admin panel (INTEGRATION_BRIEF §6.3a): this route only accepts new
// applications. Listing, reviewing and deciding on them happen in the Lender CRM.

// GET used to list every application for the admin panel. Answer 404, as for
// any other removed admin route (not 405, which would say the route exists).
export function GET() {
  return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

// POST new application
export async function POST(request: Request) {
  try {
    await dbConnect();

    // Status, admin notes, eligibility and the CRM sync fields are the server's
    // to set. A submitted crmSyncStatus: "sent" must never skip the CRM push.
    const body = await request.json();
    const data = body && typeof body === 'object' && !Array.isArray(body) ? stripServerOwnedFields(body) : body;

    // Bug 20: server-side DOB validation (calendar-accurate)
    if (data.dateOfBirth) {
      const dobError = validateDOB(data.dateOfBirth);
      if (dobError) {
        return NextResponse.json({ error: dobError }, { status: 400 });
      }
    }

    // UAT fix: email format validation
    const EMAIL_PATTERN = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;
    if (data.email && !EMAIL_PATTERN.test(data.email)) {
      return NextResponse.json({ error: 'Invalid email format' }, { status: 400 });
    }

    // employerName: required, max 50 chars
    const EMPLOYER_NAME_MAX_LENGTH = 50;
    if (!data.employerName || typeof data.employerName !== 'string' || !data.employerName.trim()) {
      return NextResponse.json({ error: 'Employer name is required' }, { status: 400 });
    }
    if (data.employerName.length > EMPLOYER_NAME_MAX_LENGTH) {
      return NextResponse.json({ error: `Employer name must not exceed ${EMPLOYER_NAME_MAX_LENGTH} characters` }, { status: 400 });
    }

    // loanAmount: type, finite, non-negative, spec maximum ₹100 Crore
    if (typeof data.loanAmount !== 'number' || !Number.isFinite(data.loanAmount) || data.loanAmount < 0) {
      return NextResponse.json({ error: 'Loan amount must be a valid non-negative number' }, { status: 400 });
    }
    const MAX_LOAN_AMOUNT = 1_00_00_00_000;
    if (data.loanAmount > MAX_LOAN_AMOUNT) {
      return NextResponse.json(
        { error: 'Loan amount must not exceed ₹1,00,00,00,000 (100 Crore)' },
        { status: 400 }
      );
    }

    // monthlyIncome: type, finite, positive (division-by-zero guard + spec maximum ₹5 Crore)
    if (typeof data.monthlyIncome !== 'number' || !Number.isFinite(data.monthlyIncome) || data.monthlyIncome <= 0) {
      return NextResponse.json({ error: 'Monthly income must be a valid positive number' }, { status: 400 });
    }
    const MAX_MONTHLY_INCOME = 5_00_00_000;
    if (data.monthlyIncome > MAX_MONTHLY_INCOME) {
      return NextResponse.json(
        { error: 'Monthly income must not exceed ₹5,00,00,000 (5 Crore)' },
        { status: 400 }
      );
    }

    // existingLoans[i].outstandingAmount: negative values can game analyzeDebtLoad eligibility score;
    // values above ₹500 crore are rejected as unrealistic.
    const MAX_OUTSTANDING_AMOUNT = 5_00_00_00_000;
    if (Array.isArray(data.existingLoans)) {
      for (const loan of data.existingLoans) {
        if (
          loan === null ||
          typeof loan !== 'object' ||
          typeof loan.outstandingAmount !== 'number' ||
          !Number.isFinite(loan.outstandingAmount) ||
          loan.outstandingAmount < 0
        ) {
          return NextResponse.json({ error: 'Invalid existing loan data' }, { status: 400 });
        }
        if (loan.outstandingAmount > MAX_OUTSTANDING_AMOUNT) {
          return NextResponse.json(
            { error: 'Outstanding loan amount must not exceed ₹5,00,00,00,000 (500 Crore)' },
            { status: 400 }
          );
        }
      }
    } else if (data.existingLoans !== undefined) {
      return NextResponse.json({ error: 'existingLoans must be an array' }, { status: 400 });
    }

    // expectedEMI: negative value is truthy → bypasses recalculation → games DTI/FOIR scores
    if (typeof data.expectedEMI !== 'number' || !Number.isFinite(data.expectedEMI) || data.expectedEMI < 0) {
      data.expectedEMI = 0;
    }

    // Bug 5: enforce type-specific loan minimums (fix: removed falsy-bypass for loanAmount === 0)
    const minAmount = data.loanType === 'secured' ? 100000 : 50000;
    if (data.loanAmount < minAmount) {
      return NextResponse.json(
        { error: `Minimum loan amount for ${data.loanType} loans is ₹${minAmount.toLocaleString('en-IN')}` },
        { status: 400 }
      );
    }

    // Calculate EMI if not provided — use submitted interestRate, fall back to 12%
    if (!data.expectedEMI && data.loanAmount && data.preferredTenure) {
      const emiResult = calculateEMI(
        data.loanAmount,
        data.interestRate || 12,
        data.preferredTenure / 12,
        'monthly'
      );
      data.expectedEMI = emiResult.emi;
    }

    // Calculate eligibility
    const eligibilityResult = calculateEligibility(data);
    data.eligibilityScore = eligibilityResult.score;
    data.eligibilityStatus = eligibilityResult.status;

    // Everything the Lender CRM's intake would refuse is refused here, because
    // nobody in LOS would ever see a CRM rejection (crmRules.ts, same rules).
    const crmErrors = validateForCrm(data);
    if (Object.keys(crmErrors).length) {
      return NextResponse.json(
        { error: `Validation failed: ${Object.keys(crmErrors).join(', ')}`, errors: crmErrors },
        { status: 400 }
      );
    }

    // Create application. It is saved first, as pending for the CRM.
    data.crmSyncStatus = 'pending';
    const application = await Application.create(data);

    // Then pushed to the Lender CRM AFTER the applicant has their answer: a
    // CRM that is down or slow never shows up as an error here. A failed push
    // is retried by POST /api/integrations/crm/retry. Without CRM config the
    // application simply stays pending until it is configured.
    if (getCrmConfig()) {
      const id = String(application._id);
      runAfterResponse('crm-push', () => syncApplication(id));
    }

    return NextResponse.json({
      success: true,
      application,
      eligibility: eligibilityResult,
    });
  } catch (error) {
    console.error('Error creating application:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Failed to create application', details: errorMessage },
      { status: 500 }
    );
  }
}
