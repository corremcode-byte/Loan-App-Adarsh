'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Info, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import SiteHeader from '@/components/layout/SiteHeader';
import { toast } from '@/components/ui/Toast';
import ContactVerification from '@/components/forms/ContactVerification';
import LoanTypeSelector from '@/components/forms/LoanTypeSelector';
import PersonalDetails from '@/components/forms/PersonalDetails';
import AddressDetails from '@/components/forms/AddressDetails';
import DocumentDetails from '@/components/forms/DocumentDetails';
import FinancialDetails from '@/components/forms/FinancialDetails';
import CollateralDetails from '@/components/forms/CollateralDetails';
import LoanDetails from '@/components/forms/LoanDetails';
import EligibilityResult from '@/components/EligibilityResult';
import { ApplicationFormData, Collateral, ExistingLoan, EligibilityResult as EligibilityResultType, FormStep } from '@/types';
import { recommendLoanSlab, formatSlabAmount, SlabRecommendationResult } from '@/lib/loanSlabRecommendation';
import { validateFormStep } from '@/lib/formValidation';
import { formatINR } from '@/lib/money';
import { validateGSTIN } from '@/lib/gstinValidation';
import {
  SIGNATURE_BYTES, allowedDocumentKinds, checkDocumentFile, checkDocumentSet, type DocumentKind,
} from '@/lib/documentRules';
import { isValidSubmissionKey, newSubmissionKey } from '@/lib/submissionKey';

const initialFormData: ApplicationFormData = {
  phoneNumber: '',
  loanType: 'unsecured',
  firstName: '',
  middleName: '',
  lastName: '',
  gender: '',
  dateOfBirth: '',
  maritalStatus: '',
  email: '',
  address: {
    street: '',
    city: '',
    state: '',
    pincode: '',
  },
  panNumber: '',
  aadhaarNumber: '',
  occupation: '',
  employerName: '',
  monthlyIncome: 0,
  yearsOfExperience: 0,
  hasExistingLoans: 'no',
  existingLoans: [],
  collateral: undefined,
  loanAmount: 0,
  loanPurpose: '',
  preferredTenure: 0,
  interestRate: 12,
  expectedEMI: 0,
  cibilScore: 0,
};

const steps: { key: FormStep; label: string }[] = [
  { key: 'contact', label: 'Contact' },
  { key: 'loan-type', label: 'Type' },
  { key: 'personal', label: 'Personal' },
  { key: 'address', label: 'Address' },
  // Documents come after Financial: whether a salary slip is asked for depends on the occupation chosen there.
  { key: 'financial', label: 'Financial' },
  { key: 'documents', label: 'Documents' },
  { key: 'loan-details', label: 'Loan' },
  { key: 'review', label: 'Review' },
];

// ── Draft persistence — Bug #27 ──────────────────────────────────────────────
// Not persisted: the verified-email token (page state only), panNumber/aadhaarNumber
// (government identity documents), expectedEMI (derived/calculated).

const DRAFT_STORAGE_KEY_BASE = 'loanease_apply_draft';
// One draft per org's apply link, so a draft started on one lender's link
// never shows up on another's. Absent slug (/apply) keeps the old key.
const draftStorageKey = (orgSlug?: string) => (orgSlug ? `${DRAFT_STORAGE_KEY_BASE}:${orgSlug}` : DRAFT_STORAGE_KEY_BASE);
const DRAFT_VERSION = 'v1';
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

function saveDraft(DRAFT_STORAGE_KEY: string, formData: ApplicationFormData, submissionKey: string): void {
  if (!formData.phoneNumber) return;
  try {
    sessionStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        _version: DRAFT_VERSION,
        _savedAt: Date.now(),
        // This form's id (lib/submissionKey.ts): kept with the draft, so a
        // reload and a resubmit of the same form still send the same key.
        submissionKey,
        phoneNumber:       formData.phoneNumber,
        loanType:          formData.loanType,
        firstName:         formData.firstName,
        middleName:        formData.middleName,
        lastName:          formData.lastName,
        gender:            formData.gender,
        dateOfBirth:       formData.dateOfBirth,
        maritalStatus:     formData.maritalStatus,
        email:             formData.email,
        address:           { ...formData.address },
        occupation:        formData.occupation,
        employerName:      formData.employerName,
        monthlyIncome:     formData.monthlyIncome,
        yearsOfExperience: formData.yearsOfExperience,
        hasExistingLoans:  formData.hasExistingLoans,
        existingLoans:     formData.existingLoans.map((l) => ({ ...l })),
        collateral:        formData.collateral ? { ...formData.collateral } : undefined,
        loanAmount:        formData.loanAmount,
        loanPurpose:       formData.loanPurpose,
        preferredTenure:   formData.preferredTenure,
        interestRate:      formData.interestRate,
        cibilScore:        formData.cibilScore,
      })
    );
  } catch {
    // quota exceeded or storage unavailable — degrade silently
  }
}

function loadDraft(DRAFT_STORAGE_KEY: string): Partial<ApplicationFormData> | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const d = parsed as Record<string, unknown>;

    if (d._version !== DRAFT_VERSION) {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      return null;
    }
    if (typeof d._savedAt !== 'number' || Date.now() - d._savedAt > DRAFT_MAX_AGE_MS) {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      return null;
    }

    // Per-field validators — invalid values fall back to initialFormData defaults
    const str = (key: string, def = ''): string => {
      const v = d[key];
      return typeof v === 'string' ? v : def;
    };
    const safeNum = (key: string, def = 0): number => {
      const v = d[key];
      return typeof v === 'number' && isFinite(v) && v >= 0 ? v : def;
    };
    const oneOf = <T extends string>(key: string, allowed: readonly T[], def: T): T => {
      const v = d[key];
      return (allowed as readonly string[]).includes(v as string) ? (v as T) : def;
    };

    // Validate nested address object
    const rawAddr = d.address;
    let address = { ...initialFormData.address };
    if (rawAddr && typeof rawAddr === 'object' && !Array.isArray(rawAddr)) {
      const a = rawAddr as Record<string, unknown>;
      address = {
        street:  typeof a.street  === 'string' ? a.street  : '',
        city:    typeof a.city    === 'string' ? a.city    : '',
        state:   typeof a.state   === 'string' ? a.state   : '',
        pincode: typeof a.pincode === 'string' ? a.pincode : '',
      };
    }

    // Validate existingLoans array
    const TENURE_VALUES = ['monthly', 'quarterly', 'half-yearly', 'yearly'] as const;
    const existingLoans: ExistingLoan[] = Array.isArray(d.existingLoans)
      ? d.existingLoans
          .filter(
            (item): item is Record<string, unknown> =>
              item !== null && typeof item === 'object' && !Array.isArray(item)
          )
          .map((item) => ({
            loanType: typeof item.loanType === 'string' ? item.loanType : '',
            outstandingAmount:
              typeof item.outstandingAmount === 'number' &&
              isFinite(item.outstandingAmount) &&
              item.outstandingAmount >= 0
                ? item.outstandingAmount
                : 0,
            emi:
              typeof item.emi === 'number' && isFinite(item.emi) && item.emi >= 0
                ? item.emi
                : 0,
            tenure: (TENURE_VALUES as readonly string[]).includes(item.tenure as string)
              ? (item.tenure as ExistingLoan['tenure'])
              : 'monthly',
          }))
      : [];

    // Validate optional collateral object
    const rawCol = d.collateral;
    let collateral: Collateral | undefined;
    if (rawCol && typeof rawCol === 'object' && !Array.isArray(rawCol)) {
      const c = rawCol as Record<string, unknown>;
      const PROP_TYPES = ['residential', 'commercial', 'land', 'vehicle', 'gold', 'other'] as const;
      const OWN_VALUES  = ['self-owned', 'co-owned', 'parental'] as const;
      collateral = {
        propertyType: (PROP_TYPES as readonly string[]).includes(c.propertyType as string)
          ? (c.propertyType as Collateral['propertyType'])
          : 'residential',
        estimatedValue:
          typeof c.estimatedValue === 'number' &&
          isFinite(c.estimatedValue) &&
          c.estimatedValue >= 0
            ? c.estimatedValue
            : 0,
        ownershipStatus: (OWN_VALUES as readonly string[]).includes(c.ownershipStatus as string)
          ? (c.ownershipStatus as Collateral['ownershipStatus'])
          : 'self-owned',
        propertyAddress: typeof c.propertyAddress === 'string' ? c.propertyAddress : '',
      };
    }

    return {
      phoneNumber:       str('phoneNumber'),
      loanType:          oneOf('loanType',  ['secured', 'unsecured', ''] as const, '' as ApplicationFormData['loanType']),
      firstName:         str('firstName'),
      middleName:        str('middleName'),
      lastName:          str('lastName'),
      gender:            oneOf('gender', ['male', 'female', 'other', ''] as const, '' as ApplicationFormData['gender']),
      dateOfBirth:       str('dateOfBirth'),
      maritalStatus:     oneOf('maritalStatus', ['single', 'married', 'divorced', 'widowed', ''] as const, '' as ApplicationFormData['maritalStatus']),
      email:             str('email'),
      address,
      occupation:        oneOf('occupation', ['salaried', 'self-employed', 'business', 'retired', ''] as const, '' as ApplicationFormData['occupation']),
      employerName:      str('employerName'),
      monthlyIncome:     safeNum('monthlyIncome'),
      yearsOfExperience: safeNum('yearsOfExperience'),
      hasExistingLoans:  oneOf('hasExistingLoans', ['yes', 'no', ''] as const, 'no' as ApplicationFormData['hasExistingLoans']),
      existingLoans,
      collateral,
      loanAmount:        safeNum('loanAmount'),
      loanPurpose:       str('loanPurpose'),
      preferredTenure:   safeNum('preferredTenure'),
      interestRate:      safeNum('interestRate', 12),
      cibilScore:        safeNum('cibilScore'),
    };
  } catch {
    try { sessionStorage.removeItem(DRAFT_STORAGE_KEY); } catch { /* noop */ }
    return null;
  }
}

/** The submission key saved with a still-valid draft, if any. */
function loadDraftSubmissionKey(DRAFT_STORAGE_KEY: string): string | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Record<string, unknown> | null;
    if (!d || d._version !== DRAFT_VERSION) return null;
    if (typeof d._savedAt !== 'number' || Date.now() - d._savedAt > DRAFT_MAX_AGE_MS) return null;
    return isValidSubmissionKey(d.submissionKey) ? d.submissionKey : null;
  } catch {
    return null;
  }
}

function clearDraft(DRAFT_STORAGE_KEY: string): void {
  try {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch { /* noop */ }
}

/**
 * The apply wizard. Multi-org (P5): `orgSlug` is the org of the apply link
 * (/<slug>/apply); absent on /apply, which is the default org's. It goes with
 * the email code requests and the application. `orgName` is that org's name,
 * shown in the header so the borrower sees which lender they apply to;
 * `basePath` ('' for the home org, '/<slug>' for another) keeps the header
 * links and the thank-you page in that org's LOS.
 */
export default function ApplyWizard({ orgSlug, orgName, orgLogo, basePath = '' }: { orgSlug?: string; orgName?: string; orgLogo?: string | null; basePath?: string }) {
  const draftKey = draftStorageKey(orgSlug);
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState<FormStep>('contact');
  // The signed token from POST /api/otp/email/verify, for verifiedEmail. In
  // memory only: after a reload the email is verified again.
  const [emailToken, setEmailToken] = useState('');
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [contactNotice, setContactNotice] = useState('');
  // Where to go after verifying when the applicant was sent back from the submit.
  const [returnStep, setReturnStep] = useState<FormStep | null>(null);
  const [formData, setFormData] = useState<ApplicationFormData>(initialFormData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [eligibilityResult, setEligibilityResult] = useState<EligibilityResultType | null>(null);
  const [showEligibility, setShowEligibility] = useState(false);
  const [slabRecommendation, setSlabRecommendation] = useState<SlabRecommendationResult | null>(null);

  // Lifted from FinancialDetails — needed in validateStep for submission-path GSTIN validation.
  const [gstinNumber, setGstinNumber] = useState('');

  // Uploaded documents. Kept in memory only, never in the draft: after a reload
  // they have to be chosen again. A file that fails the checks is not kept;
  // its message stays in documentFileErrors until another file is chosen.
  const [documentFiles, setDocumentFiles] = useState<Partial<Record<DocumentKind, File>>>({});
  const [documentFileErrors, setDocumentFileErrors] = useState<Record<string, string>>({});

  const handleDocumentFile = useCallback(async (kind: DocumentKind, file: File | null) => {
    const key = `document_${kind}`;
    setErrors((prev) => ({ ...prev, [key]: '' }));
    if (!file) {
      setDocumentFiles((prev) => { const next = { ...prev }; delete next[kind]; return next; });
      setDocumentFileErrors((prev) => ({ ...prev, [key]: '' }));
      return;
    }
    // The same checks as the server and the CRM, including the file's real bytes.
    let head = new Uint8Array();
    try { head = new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer()); } catch { /* unreadable: fails below */ }
    const problem = checkDocumentFile({ name: file.name, type: file.type, size: file.size, head });
    if (problem) {
      setDocumentFiles((prev) => { const next = { ...prev }; delete next[kind]; return next; });
      setDocumentFileErrors((prev) => ({ ...prev, [key]: problem }));
      return;
    }
    setDocumentFiles((prev) => ({ ...prev, [kind]: file }));
    setDocumentFileErrors((prev) => ({ ...prev, [key]: '' }));
  }, []);

  /** The chosen files this applicant may send (a salary slip only while salaried). */
  const filesToSend = (): Partial<Record<DocumentKind, File>> => {
    const allowed = allowedDocumentKinds(formData);
    return Object.fromEntries(Object.entries(documentFiles).filter(([k]) => allowed.includes(k as DocumentKind)));
  };

  const handleGstinChange = useCallback((value: string) => {
    setGstinNumber(value);
    setErrors((prev) => ({ ...prev, gstin: '' }));
  }, []);

  // Prevents the save effect from recreating the draft after a successful submission
  const submittedRef = useRef(false);
  // True while a submit request is in flight: a second click before React
  // re-renders the disabled button is ignored.
  const submittingRef = useRef(false);
  // This form's submission key, made when the wizard starts (or restored with
  // the draft). The server returns the stored application for a key it has
  // already seen, so the same form is never stored or sent to the CRM twice.
  const submissionKeyRef = useRef('');

  // Restore draft on mount. sessionStorage is not available during SSR, so this
  // runs only on the client after hydration.
  useEffect(() => {
    submissionKeyRef.current = loadDraftSubmissionKey(draftKey) || newSubmissionKey();
    const draft = loadDraft(draftKey);
    if (!draft) return;
    setFormData({
      ...initialFormData,
      ...draft,
      // Excluded fields: always enforce defaults regardless of storage content
      panNumber: initialFormData.panNumber,
      aadhaarNumber: initialFormData.aadhaarNumber,
      expectedEMI: initialFormData.expectedEMI,
    } as ApplicationFormData);
  }, [draftKey]); // runs once on mount (draftKey is fixed for the page)

  // Persist allowed fields on every formData change, unless already submitted
  useEffect(() => {
    if (submittedRef.current) return;
    saveDraft(draftKey, formData, submissionKeyRef.current);
  }, [formData, draftKey]);

  // Warn before leaving a started, incomplete application
  useEffect(() => {
    if (!formData.phoneNumber) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [formData.phoneNumber]);

  const currentStepIndex = steps.findIndex((s) => s.key === currentStep);

  const updateFormData = useCallback((field: string, value: unknown) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
  }, []);

  const updateAddressField = (field: string, value: string) => {
    setFormData((prev) => ({
      ...prev,
      address: {
        ...prev.address,
        [field]: value,
      },
    }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const updateCollateralField = (field: string, value: string | number) => {
    setFormData((prev) => ({
      ...prev,
      collateral: {
        ...(prev.collateral || {
          propertyType: 'residential',
          estimatedValue: 0,
          ownershipStatus: 'self-owned',
          propertyAddress: '',
        }),
        [field]: value,
      } as Collateral,
    }));
  };

  const handleEMIChange = useCallback((emi: number) => {
    setFormData((prev) => ({
      ...prev,
      expectedEMI: emi,
    }));
  }, []);

  // Scrolls to the first input that has a validation error after React re-renders.
  const scrollToFirstError = () => {
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }, 50);
  };

  const validateStep = (): boolean => {
    const newErrors = validateFormStep(currentStep, formData);
    if (currentStep === 'financial' && formData.occupation === 'business' && gstinNumber.trim()) {
      const gstinValidationError = validateGSTIN(gstinNumber);
      if (gstinValidationError) newErrors.gstin = gstinValidationError;
    }
    if (currentStep === 'documents') {
      Object.assign(newErrors, checkDocumentSet(formData, filesToSend()));
      for (const [key, message] of Object.entries(documentFileErrors)) if (message) newErrors[key] = message;
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (!validateStep()) {
      scrollToFirstError();
      return;
    }

    const stepKeys = steps.map((s) => s.key);
    const nextIndex = currentStepIndex + 1;

    // Skip collateral step for unsecured loans (it's embedded in financial step)
    while (nextIndex < stepKeys.length) {
      setCurrentStep(stepKeys[nextIndex]);
      break;
    }
  };

  const handleBack = () => {
    if (currentStepIndex > 0) {
      setCurrentStep(steps[currentStepIndex - 1].key);
    }
  };

  const checkEligibility = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/eligibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const data = await response.json();
      if (data.eligibility) {
        setEligibilityResult(data.eligibility);
        setSlabRecommendation(recommendLoanSlab(formData, data.eligibility.score));
        setShowEligibility(true);
      }
    } catch (error) {
      console.error('Error checking eligibility:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submittedRef.current) return;
    submittingRef.current = true;
    if (!submissionKeyRef.current) submissionKeyRef.current = newSubmissionKey();
    setLoading(true);
    try {
      // One multipart request: the application as JSON, plus one part per document.
      const body = new FormData();
      body.append('application', JSON.stringify({
        ...formData,
        aadhaarNumber: formData.aadhaarNumber.replace(/\s/g, ''),
        submissionKey: submissionKeyRef.current,
        emailVerificationToken: emailToken,
        ...(orgSlug ? { orgSlug } : {}),
        // The GSTIN lives in page state (FinancialDetails), so it was never submitted.
        ...(formData.occupation === 'business' && gstinNumber.trim()
          ? { gstinNumber: gstinNumber.trim().toUpperCase() }
          : {}),
      }));
      for (const [kind, file] of Object.entries(filesToSend())) {
        if (file) body.append(`document.${kind}`, file, file.name);
      }
      const response = await fetch('/api/applications', { method: 'POST', body });
      const data = await response.json().catch(() => ({}));
      if (data.success) {
        submittedRef.current = true;
        clearDraft(draftKey);
        router.push(basePath ? `/thank-you?org=${encodeURIComponent(basePath.slice(1))}` : '/thank-you');
      } else if (response.status === 401 && data.code === 'EMAIL_NOT_VERIFIED') {
        // Token expired (or the page was reloaded): verify the email again; the form data stays.
        setEmailToken('');
        setVerifiedEmail('');
        setContactNotice('Please verify your email again to submit. Your answers are kept.');
        setReturnStep('review');
        setCurrentStep('contact');
      } else if (data.errors && Object.keys(data.errors).some((k) => k.startsWith('document_'))) {
        // A document problem the server found: back to the Documents step, with the messages.
        setErrors(data.errors);
        setCurrentStep('documents');
        scrollToFirstError();
      } else if (response.status === 409 && data.error) {
        // This form was already submitted with another phone number.
        toast.error(data.error);
      } else if (response.status === 413) {
        toast.error(data.error || 'Your documents are too large. Each file may be at most 5 MB.');
      } else {
        toast.error('Failed to submit application. Please try again.');
      }
    } catch (error) {
      console.error('Error submitting application:', error);
      toast.error('An error occurred. Please try again.');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 'contact':
        return (
          <ContactVerification
            orgSlug={orgSlug}
            email={formData.email}
            phoneNumber={formData.phoneNumber}
            notice={contactNotice}
            onEmailChange={(email) => {
              updateFormData('email', email);
              // A different email needs its own code.
              if (email.trim().toLowerCase() !== verifiedEmail) setEmailToken('');
            }}
            onPhoneChange={(phone) => updateFormData('phoneNumber', phone)}
            onVerified={(token, email) => {
              setEmailToken(token);
              setVerifiedEmail(email);
              updateFormData('email', email);
              setContactNotice('');
              // Back to the review after a re-verification before submit, else on to the next step.
              setCurrentStep(returnStep ?? 'loan-type');
              setReturnStep(null);
            }}
          />
        );

      case 'loan-type':
        return (
          <div>
            <LoanTypeSelector
              selectedType={formData.loanType as 'secured' | 'unsecured' | ''}
              onSelect={(type) => updateFormData('loanType', type)}
            />
            <div className="flex justify-center mt-8">
              <Button onClick={handleNext} disabled={!formData.loanType} size="lg">
                Continue
              </Button>
            </div>
          </div>
        );

      case 'personal':
        return (
          <PersonalDetails
            data={{
              firstName: formData.firstName,
              middleName: formData.middleName,
              lastName: formData.lastName,
              gender: formData.gender as 'male' | 'female' | 'other' | '',
              dateOfBirth: formData.dateOfBirth,
              maritalStatus: formData.maritalStatus as 'single' | 'married' | 'divorced' | 'widowed' | '',
              email: formData.email,
            }}
            emailVerified={!!emailToken && formData.email === verifiedEmail}
            onChange={updateFormData}
            errors={errors}
          />
        );

      case 'address':
        return (
          <AddressDetails
            data={formData.address}
            onChange={updateAddressField}
            errors={errors}
          />
        );

      case 'documents':
        return (
          <DocumentDetails
            data={{
              panNumber: formData.panNumber,
              aadhaarNumber: formData.aadhaarNumber,
              loanType: formData.loanType,
              occupation: formData.occupation,
            }}
            onChange={updateFormData}
            files={documentFiles}
            onFileChange={handleDocumentFile}
            errors={{ ...errors, ...Object.fromEntries(Object.entries(documentFileErrors).filter(([, m]) => m)) }}
          />
        );

      case 'financial':
        return (
          <div className="space-y-8">
            <FinancialDetails
              data={{
                occupation: formData.occupation as 'salaried' | 'self-employed' | 'business' | 'retired' | '',
                employerName: formData.employerName,
                monthlyIncome: formData.monthlyIncome,
                yearsOfExperience: formData.yearsOfExperience,
                existingLoans: formData.existingLoans as ExistingLoan[],
                cibilScore: formData.cibilScore,
              }}
              hasExistingLoans={formData.hasExistingLoans}
              onHasExistingLoansChange={(value) => updateFormData('hasExistingLoans', value)}
              onChange={updateFormData}
              errors={errors}
              gstinNumber={gstinNumber}
              onGstinChange={handleGstinChange}
            />
            {formData.loanType === 'secured' && (
              <div className="border-t border-line pt-8">
                <CollateralDetails
                  data={
                    formData.collateral || {
                      propertyType: 'residential',
                      estimatedValue: 0,
                      ownershipStatus: 'self-owned',
                      propertyAddress: '',
                    }
                  }
                  onChange={updateCollateralField}
                  errors={errors}
                />
              </div>
            )}
          </div>
        );

      case 'loan-details':
        return (
          <LoanDetails
            data={{
              loanAmount: formData.loanAmount,
              loanPurpose: formData.loanPurpose,
              preferredTenure: formData.preferredTenure,
              interestRate: formData.interestRate,
            }}
            onChange={updateFormData}
            onInterestRateChange={(rate) => updateFormData('interestRate', rate)}
            onEMIChange={handleEMIChange}
            errors={errors}
            loanType={formData.loanType as 'secured' | 'unsecured'}
          />
        );

      case 'review':
        return (
          <div className="max-w-2xl mx-auto">
            {showEligibility && eligibilityResult ? (
              <div className="mb-8">
                <EligibilityResult result={eligibilityResult} />

                {/* Loan slab recommendation — shown when the person doesn't qualify for the full amount */}
                {slabRecommendation && slabRecommendation.recommendedSlab < slabRecommendation.requestedAmount && (
                  <div className="mt-6 rounded-cu border border-warning/30 bg-warning-bg p-5">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gold">
                        <Info className="h-5 w-5 text-on-gold" aria-hidden="true" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-semibold text-warning-text mb-1">
                          {slabRecommendation.recommendedSlab === 0
                            ? 'No Offer Available'
                            : 'Alternative Offer Available'}
                        </h4>
                        <p className="text-sm text-warning-text leading-relaxed mb-4">
                          {slabRecommendation.frontendMessage}
                        </p>

                        {slabRecommendation.recommendedSlab > 0 && (
                          <div className="mb-4 flex flex-wrap items-center gap-3">
                            <div className="rounded-cu-sm border border-warning/30 bg-card px-4 py-2.5 text-center min-w-[100px]">
                              <p className="text-xs font-medium text-warning mb-0.5">We Can Offer</p>
                              <p className="text-lg font-bold text-warning-text">
                                {formatSlabAmount(slabRecommendation.recommendedSlab)}
                              </p>
                            </div>
                            <span className="text-warning font-bold text-lg">vs</span>
                            <div className="rounded-cu-sm border border-warning/30 bg-card px-4 py-2.5 text-center min-w-[100px]">
                              <p className="text-xs font-medium text-warning mb-0.5">You Requested</p>
                              <p className="text-lg font-bold text-warning-text">
                                {formatSlabAmount(slabRecommendation.requestedAmount)}
                              </p>
                            </div>
                            <div className="rounded-cu-sm border border-warning/30 bg-card px-4 py-2.5 text-center">
                              <p className="text-xs font-medium text-warning mb-0.5">Coverage</p>
                              <p className="text-lg font-bold text-warning-text">
                                {slabRecommendation.percentageOfRequested}%
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Binding constraint explanation (Bug 12) */}
                        {(() => {
                          const { bindingConstraint, foirReason, ltiReason, turnoverReason, collateralReason, cibilReason, scoreReason } = slabRecommendation.reasoning;
                          const constraintReasonMap: Record<string, string | null> = {
                            FOIR: foirReason,
                            LTI: ltiReason,
                            Turnover: turnoverReason,
                            Collateral: collateralReason,
                            CIBIL: cibilReason,
                            Score: scoreReason,
                          };
                          const constraintReason = constraintReasonMap[bindingConstraint];
                          if (!constraintReason) return null;
                          return (
                            <div className="mb-4 p-3 bg-warning-bg rounded-cu-sm border border-warning/30">
                              <p className="text-xs font-semibold uppercase tracking-wide text-warning-text mb-1">
                                Why this amount? — {bindingConstraint} limit applied
                              </p>
                              <p className="text-xs text-warning-text">{constraintReason}</p>
                            </div>
                          );
                        })()}

                        {slabRecommendation.improvementTips.length > 0 && (
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-warning-text mb-2">
                              How to improve your offer
                            </p>
                            <ul className="space-y-1.5">
                              {slabRecommendation.improvementTips.map((tip, i) => (
                                <li key={i} className="flex items-start gap-2 text-xs text-warning-text">
                                  <span className="mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-warning-bg text-[10px] font-bold text-warning-text">
                                    {i + 1}
                                  </span>
                                  {tip}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-col items-center gap-3 mt-6">
                  <div className="flex gap-4 justify-center">
                    <Button variant="outline" onClick={() => setShowEligibility(false)} disabled={loading}>
                      Edit Application
                    </Button>
                    <Button onClick={handleSubmit} loading={loading} disabled={loading}>
                      Submit Application
                    </Button>
                  </div>
                  {loading && (
                    <p className="text-sm text-muted flex items-center gap-2">
                      <Loader2 className="animate-spin h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      Submitting your application — please wait, don&apos;t close this page.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <Card>
                <h2 className="text-xl font-semibold text-foreground text-center mb-6">
                  Review Your Application
                </h2>
                <div className="space-y-6">
                  {/* Personal Info Summary */}
                  <div className="border-b border-line pb-5">
                    <h3 className="text-sm font-semibold text-ink uppercase tracking-wide mb-3">
                      Personal Information
                    </h3>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <span className="text-muted">Name</span>
                        <p className="font-medium text-foreground">{`${formData.firstName} ${formData.middleName ? formData.middleName + ' ' : ''}${formData.lastName}`}</p>
                      </div>
                      <div>
                        <span className="text-muted">Phone</span>
                        <p className="font-medium text-foreground">+91 {formData.phoneNumber}</p>
                      </div>
                      <div>
                        <span className="text-muted">Email</span>
                        <p className="font-medium text-foreground">{formData.email}</p>
                      </div>
                      <div>
                        <span className="text-muted">Gender</span>
                        <p className="font-medium text-foreground capitalize">{formData.gender}</p>
                      </div>
                    </div>
                  </div>

                  {/* Financial Info Summary */}
                  <div className="border-b border-line pb-5">
                    <h3 className="text-sm font-semibold text-ink uppercase tracking-wide mb-3">
                      Financial Information
                    </h3>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="min-w-0">
                        <span className="text-muted">Occupation</span>
                        <p className="font-medium text-foreground capitalize">{formData.occupation}</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Monthly Income</span>
                        <p className="font-medium text-foreground break-all">{formatINR(formData.monthlyIncome)}</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Experience</span>
                        <p className="font-medium text-foreground">{formData.yearsOfExperience} years</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Existing Loans</span>
                        <p className="font-medium text-foreground">{formData.existingLoans.length}</p>
                      </div>
                    </div>
                  </div>

                  {/* Loan Info Summary */}
                  <div className="bg-accent-soft rounded-cu p-5">
                    <h3 className="text-sm font-semibold text-ink uppercase tracking-wide mb-3">
                      Loan Details
                    </h3>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="min-w-0">
                        <span className="text-muted">Type</span>
                        <p className="font-medium text-foreground capitalize">{formData.loanType}</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Amount</span>
                        <p className="font-semibold text-ink break-all">{formatINR(formData.loanAmount)}</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Purpose</span>
                        <p className="font-medium text-foreground capitalize">{formData.loanPurpose.replace(/-/g, ' ')}</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Tenure</span>
                        <p className="font-medium text-foreground">{formData.preferredTenure} months</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Interest Rate</span>
                        <p className="font-medium text-foreground">{formData.interestRate}% p.a.</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-muted">Expected EMI</span>
                        <p className="font-semibold text-ink break-all">{formatINR(formData.expectedEMI)}</p>
                      </div>
                    </div>
                  </div>

                  {/* Collateral Summary (secured loans only) */}
                  {formData.loanType === 'secured' && formData.collateral && (
                    <div className="rounded-cu p-5 border border-line">
                      <h3 className="text-sm font-semibold text-ink uppercase tracking-wide mb-3">
                        Collateral Details
                      </h3>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div className="min-w-0">
                          <span className="text-muted">Property Type</span>
                          <p className="font-medium text-foreground capitalize">{formData.collateral.propertyType}</p>
                        </div>
                        <div className="min-w-0">
                          <span className="text-muted">Estimated Value</span>
                          <p className="font-medium text-foreground break-all">{formatINR(formData.collateral.estimatedValue)}</p>
                        </div>
                        <div className="min-w-0">
                          <span className="text-muted">Ownership</span>
                          <p className="font-medium text-foreground capitalize">{formData.collateral.ownershipStatus.replace(/-/g, ' ')}</p>
                        </div>
                        <div className="min-w-0">
                          <span className="text-muted">Coverage vs Loan</span>
                          <p className="mt-0.5">
                            <span className="cu-badge" data-tone={formData.collateral.estimatedValue >= formData.loanAmount ? 'success' : 'danger'}>
                              {formData.collateral.estimatedValue >= formData.loanAmount ? 'Sufficient' : 'Insufficient'} ({Math.round((formData.collateral.estimatedValue / formData.loanAmount) * 100)}%)
                            </span>
                          </p>
                        </div>
                        {formData.collateral.propertyAddress && (
                          <div className="col-span-2 min-w-0">
                            <span className="text-muted">Property Address</span>
                            <p className="font-medium text-foreground break-words">{formData.collateral.propertyAddress}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-8 flex justify-center">
                  <Button onClick={checkEligibility} loading={loading} size="lg">
                    Check Eligibility &amp; Submit
                  </Button>
                </div>
              </Card>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-page">
      <SiteHeader variant="apply" orgName={orgName} orgLogo={orgLogo} basePath={basePath} />

      <main className="max-w-4xl mx-auto px-4 py-6 sm:px-6 lg:px-8">
        {/* Progress Steps */}
        {currentStep !== 'contact' && (
          <div className="mb-10">
            {/* Desktop stepper — full step indicators */}
            <div className="hidden md:flex items-center justify-between">
              {steps.slice(1).map((step, index) => {
                const stepIndex = index + 1;
                const isCompleted = stepIndex < currentStepIndex;
                const isCurrent = steps[stepIndex].key === currentStep;
                const canNavigate = isCompleted;

                return (
                  <React.Fragment key={step.key}>
                    <div className="flex flex-col items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => canNavigate && setCurrentStep(step.key)}
                        disabled={!canNavigate}
                        className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold transition-all ${
                          isCompleted
                            ? 'bg-brand text-white hover:bg-brand-hover cursor-pointer shadow-card'
                            : isCurrent
                            ? 'bg-brand text-white cursor-default ring-2 ring-offset-2 ring-offset-page ring-accent'
                            : 'bg-subtle text-faint cursor-not-allowed'
                        }`}
                        title={canNavigate ? `Go back to ${step.label}` : ''}
                      >
                        {isCompleted ? (
                          <Check className="w-4 h-4" strokeWidth={3} aria-hidden="true" />
                        ) : (
                          stepIndex
                        )}
                      </button>
                      <span
                        onClick={() => canNavigate && setCurrentStep(step.key)}
                        className={`text-xs font-medium ${
                          isCurrent
                            ? 'text-ink font-semibold'
                            : isCompleted
                            ? 'text-muted cursor-pointer hover:text-ink'
                            : 'text-faint'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                    {index < steps.length - 2 && (
                      <div
                        className={`flex-1 h-[2px] mx-1.5 rounded-full ${
                          isCompleted ? 'bg-brand' : 'bg-line'
                        }`}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Mobile stepper — compact "Step X of Y" + progress bar */}
            <div className="md:hidden">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-sm font-semibold text-foreground">
                  Step {currentStepIndex} of {steps.length - 1}
                </span>
                <span className="text-sm font-medium text-ink">
                  {steps[currentStepIndex]?.label}
                </span>
              </div>
              <div className="h-1.5 bg-line rounded-full overflow-hidden">
                <div
                  className="h-full bg-brand rounded-full transition-all duration-300"
                  style={{
                    width: `${(currentStepIndex / (steps.length - 1)) * 100}%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Step Content */}
        <div className="animate-fadeIn">{renderStepContent()}</div>

        {/* Navigation Buttons */}
        {!['contact', 'loan-type', 'review'].includes(currentStep) && (
          <div className="mt-8 max-w-2xl mx-auto border-t border-line pt-6 flex justify-between">
            <Button variant="outline" size="lg" onClick={handleBack}>
              Back
            </Button>
            <Button size="lg" onClick={handleNext}>Continue</Button>
          </div>
        )}
      </main>
    </div>
  );
}
