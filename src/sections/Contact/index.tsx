import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  MapPin,
  Phone,
  At,
  Paperclip,
  X,
} from '@phosphor-icons/react';
import { gsap, ScrollTrigger, useGSAP, MOTION } from '../../lib/scroll';
import { useAppStore } from '../../lib/store';
import {
  formatFileSize,
  isAcceptedAttachment,
  isImageFile,
  isWeb3FormsEndpoint,
  prepareAttachmentFile,
  resolveSubmitEndpoints,
  submitTextEnquiry,
  uploadEnquiryWithAttachment,
  type PreparedAttachment,
} from '../../lib/contactUpload';
import { Footer } from '../Footer';
import siteData from '../../content/site.json';
import heroData from '../../content/hero.json';

type SubmitState = 'idle' | 'sending' | 'sent' | 'error';
type AttachmentStage = 'idle' | 'preparing' | 'ready' | 'uploading' | 'error';

interface FormValues {
  email: string;
  subject: string;
  message: string;
  honeypot: string;
}

interface FormErrors {
  email?: string;
  subject?: string;
  message?: string;
  attachment?: string;
}

/** Custom phone-integrated-with-globe SVG icon matching Contact channel badge proportions */
export function InternationalPhoneIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
    >
      {/* Phone handset on the left */}
      <path
        d="M62 44C46 46 36 60 32 82C26 114 26 144 34 176C40 200 54 214 70 214C77 214 84 210 86 202L90 184C92 176 88 168 80 165L68 160C63 158 60 153 59 147C57 134 57 120 59 107C60 101 63 96 68 94L80 89C88 86 91 78 89 70L85 52C83 45 73 43 62 44Z"
        fill="currentColor"
      />
      {/* Globe outer arc (open toward handset on left) */}
      <path
        d="M108 66A74 74 0 1 1 114 194"
        stroke="currentColor"
        strokeWidth="12"
        strokeLinecap="round"
      />
      {/* Latitude & longitude grid lines */}
      <path
        d="M148 54V202M144 54Q112 128 144 202M152 54Q192 128 152 202M100 128H222M104 88Q152 98 214 88M106 168Q152 158 214 168"
        stroke="currentColor"
        strokeWidth="10"
        strokeLinecap="round"
      />
      {/* Stylized eastern hemisphere continents */}
      <path
        d="M176 98C176 86 190 76 206 78C212 84 214 96 204 104C194 106 182 106 176 98Z"
        fill="currentColor"
      />
      <path
        d="M164 126C172 114 192 114 204 124C214 132 214 146 204 156C196 164 194 178 184 180C176 180 174 166 170 156C160 148 158 134 164 126Z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * Section 10: Contact & Footer (Light Editorial Split — Unified Single-Screen Layout)
 * - Theme: Light Sea Salt (`--sea-salt`), Deep Hull ink (`--deep-hull`), `data-nav-theme="light"`.
 * - Sized so the contact channels, enquiry form, and ocean footer fit together inside one screen.
 * - Left column: Editorial heading and structured Deep Hull icon rows (Office Address, Phone Lines,
 *   International Line, Email Addresses with smooth aqua-blue hover states).
 * - Right column: Elevated white enquiry card with Email + Subject in one row, Message details,
 *   optional RFQ file attachment, inline validation, store prefill, and multi-state submit button.
 * - Bottom: Integrated interactive Ocean Footer anchored directly beneath the contact grid.
 */
export function Contact() {
  const sectionRef = useRef<HTMLElement>(null);
  const leftColRef = useRef<HTMLDivElement>(null);
  const rightColRef = useRef<HTMLDivElement>(null);
  const formCardRef = useRef<HTMLDivElement>(null);
  const formGlareRef = useRef<HTMLDivElement>(null);
  const submitBtnRef = useRef<HTMLButtonElement>(null);
  const checkPathRef = useRef<SVGPathElement>(null);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prepAbortRef = useRef<AbortController | null>(null);

  const prefilledStoreEnquiry = useAppStore((s) => s.prefilledStoreEnquiry);
  const setPrefilledStoreEnquiry = useAppStore((s) => s.setPrefilledStoreEnquiry);

  const [reduceMotion, setReduceMotion] = useState(false);
  const [values, setValues] = useState<FormValues>({
    email: '',
    subject: '',
    message: '',
    honeypot: '',
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<FormErrors>({});
  const [attachment, setAttachment] = useState<PreparedAttachment | null>(null);
  const [pendingFileMeta, setPendingFileMeta] = useState<{
    name: string;
    isImage: boolean;
  } | null>(null);
  const [attachmentStage, setAttachmentStage] = useState<AttachmentStage>('idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [isSlowRelay, setIsSlowRelay] = useState(false);
  const [submitErrorDetail, setSubmitErrorDetail] = useState<string | null>(null);
  const [isPressed, setIsPressed] = useState(false);

  const contactCopy = siteData?.contact_section;
  const fieldsCopy = contactCopy?.fields;
  const submitCopy = contactCopy?.submit;
  const bandCopy = contactCopy?.details_band;
  const officesInfo = siteData?.contact_and_offices;
  const emails = officesInfo?.emails ?? [];
  const phones = officesInfo?.phones ?? [];
  const internationalLine = officesInfo?.international_line ?? '+1 945 9972408';
  const headOffice = officesInfo?.head_office;
  const opsEmail = emails[0] ?? 'info@globalmarinesupplies.com';
  const membershipLogos = heroData?.hero_section?.pill_logos ?? [];
  const configuredEndpoint =
    import.meta.env.VITE_CONTACT_ENDPOINT?.trim() ||
    contactCopy?.form_endpoint?.trim() ||
    'https://formsubmit.co/ajax/info@globalmarinesupplies.com';
  const {
    jsonEndpoint,
    uploadEndpoint,
    isFormSubmit,
  } = resolveSubmitEndpoints(configuredEndpoint);
  const web3FormsKey = import.meta.env.VITE_WEB3FORMS_ACCESS_KEY?.trim() || '';

  // Entrance choreography & reduced-motion preference via gsap.matchMedia()
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(
        {
          desktopMotion: '(min-width: 1024px) and (prefers-reduced-motion: no-preference)',
          mobileMotion: '(max-width: 1023px) and (prefers-reduced-motion: no-preference)',
          reduceMotion: '(prefers-reduced-motion: reduce)',
        },
        (context) => {
          const { desktopMotion, mobileMotion, reduceMotion: isReduced } =
            context.conditions ?? {};
          setReduceMotion(Boolean(isReduced));

          if (!leftColRef.current || !rightColRef.current) return;

          if (isReduced) {
            gsap.set([leftColRef.current, rightColRef.current], {
              opacity: 1,
              x: 0,
              y: 0,
            });
            return;
          }

          if (desktopMotion) {
            const tl = gsap.timeline({ paused: true });
            tl.fromTo(
              leftColRef.current,
              { opacity: 0, x: -56 },
              {
                opacity: 1,
                x: 0,
                duration: 1.35,
                ease: MOTION.easeOut,
              },
              0
            ).fromTo(
              rightColRef.current,
              { opacity: 0, x: 56 },
              {
                opacity: 1,
                x: 0,
                duration: 1.35,
                ease: MOTION.easeOut,
              },
              0
            );

            ScrollTrigger.create({
              trigger: sectionRef.current,
              start: 'top 58%',
              onEnter: () => tl.play(),
            });

            ScrollTrigger.create({
              trigger: sectionRef.current,
              start: 'top 92%',
              onLeaveBack: () => tl.pause(0),
            });
          } else if (mobileMotion) {
            const tl = gsap.timeline({ paused: true });
            tl.fromTo(
              [leftColRef.current, rightColRef.current],
              { opacity: 0, y: 28 },
              {
                opacity: 1,
                y: 0,
                duration: 1.05,
                stagger: 0.14,
                ease: MOTION.easeOut,
              },
              0
            );

            ScrollTrigger.create({
              trigger: sectionRef.current,
              start: 'top 62%',
              onEnter: () => tl.play(),
            });

            ScrollTrigger.create({
              trigger: sectionRef.current,
              start: 'top 94%',
              onLeaveBack: () => tl.pause(0),
            });
          }
        }
      );
      return () => mm.revert();
    },
    { scope: sectionRef }
  );

  // Abort any in-flight attachment preparation on unmount
  useEffect(() => {
    return () => {
      prepAbortRef.current?.abort();
    };
  }, []);

  // Show calm waiting hint if external mail relay takes longer than 6 seconds
  useEffect(() => {
    if (submitState !== 'sending') {
      setIsSlowRelay(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsSlowRelay(true);
    }, 6000);

    return () => window.clearTimeout(timer);
  }, [submitState]);

  // Pre-fill subject and message and focus Email when visitor arrives from a Store's "Request" button
  useEffect(() => {
    if (!prefilledStoreEnquiry) return;

    setValues((prev) => ({
      ...prev,
      subject: prev.subject ? prev.subject : `Enquiry: ${prefilledStoreEnquiry}`,
      message: prev.message
        ? prev.message
        : `Enquiry for ${prefilledStoreEnquiry} — Port of call & ETA: `,
    }));

    window.setTimeout(() => {
      emailInputRef.current?.focus();
    }, 150);

    setPrefilledStoreEnquiry(null);
  }, [prefilledStoreEnquiry, setPrefilledStoreEnquiry]);

  // Animate DrawSVG checkmark when submitState becomes 'sent'
  useGSAP(
    () => {
      if (submitState === 'sent' && checkPathRef.current) {
        if (reduceMotion) {
          gsap.set(checkPathRef.current, { drawSVG: '0% 100%' });
        } else {
          gsap.fromTo(
            checkPathRef.current,
            { drawSVG: '0% 0%' },
            { drawSVG: '0% 100%', duration: 0.45, ease: 'power2.out' }
          );
        }
      }
    },
    { scope: formCardRef, dependencies: [submitState, reduceMotion] }
  );

  // Field validation logic
  const validateField = (field: keyof FormValues, val: string): string | undefined => {
    const trimmed = val.trim();
    if (field === 'email') {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
      return !emailRegex.test(trimmed) ? fieldsCopy?.email_error : undefined;
    }
    if (field === 'subject') {
      return trimmed.length < 2 ? fieldsCopy?.subject_error : undefined;
    }
    if (field === 'message') {
      return trimmed.length < 6 ? fieldsCopy?.message_error : undefined;
    }
    return undefined;
  };

  const handleFieldChange = (field: keyof FormValues, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (touched[field]) {
      setErrors((prev) => ({
        ...prev,
        [field]: validateField(field, value),
      }));
    }
  };

  const handleFieldBlur = (field: keyof FormValues) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setErrors((prev) => ({
      ...prev,
      [field]: validateField(field, values[field]),
    }));
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    prepAbortRef.current?.abort();

    if (submitState === 'error') {
      setSubmitState('idle');
      setSubmitErrorDetail(null);
    }

    if (!isAcceptedAttachment(file)) {
      setErrors((prev) => ({
        ...prev,
        attachment: fieldsCopy?.attachment_error_type,
      }));
      setAttachment(null);
      setPendingFileMeta(null);
      setAttachmentStage('error');
      setUploadProgress(0);
      e.target.value = '';
      return;
    }

    const controller = new AbortController();
    prepAbortRef.current = controller;

    setErrors((prev) => ({ ...prev, attachment: undefined }));
    setAttachment(null);
    setPendingFileMeta({
      name: file.name,
      isImage: isImageFile(file),
    });
    setAttachmentStage('preparing');
    setUploadProgress(6);

    try {
      const prepared = await prepareAttachmentFile(
        file,
        (pct) => {
          if (!controller.signal.aborted) {
            setUploadProgress(pct);
          }
        },
        controller.signal
      );

      if (controller.signal.aborted) return;

      setAttachment(prepared);
      setAttachmentStage('ready');
      setUploadProgress(100);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }

      const reason =
        err instanceof Error && err.message
          ? err.message
          : fieldsCopy?.attachment_error_size;

      setErrors((prev) => ({
        ...prev,
        attachment: reason,
      }));
      setAttachment(null);
      setPendingFileMeta(null);
      setAttachmentStage('error');
      setUploadProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveAttachment = () => {
    prepAbortRef.current?.abort();
    prepAbortRef.current = null;
    setAttachment(null);
    setPendingFileMeta(null);
    setAttachmentStage('idle');
    setUploadProgress(0);
    setErrors((prev) => ({ ...prev, attachment: undefined }));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const triggerErrorShake = () => {
    if (reduceMotion || !submitBtnRef.current) return;
    gsap.fromTo(
      submitBtnRef.current,
      { x: -7 },
      {
        x: 0,
        duration: 0.4,
        ease: 'elastic.out(1.2, 0.25)',
      }
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      submitState === 'sending' ||
      submitState === 'sent' ||
      attachmentStage === 'preparing'
    ) {
      return;
    }

    // Honeypot check
    if (values.honeypot) return;

    const newErrors: FormErrors = {
      email: validateField('email', values.email),
      subject: validateField('subject', values.subject),
      message: validateField('message', values.message),
      attachment: errors.attachment,
    };

    setTouched({
      email: true,
      subject: true,
      message: true,
    });
    setErrors(newErrors);

    const hasValidationErrors = Object.values(newErrors).some(Boolean);
    if (hasValidationErrors) {
      triggerErrorShake();
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSubmitErrorDetail(
        'You appear to be offline. Reconnect to the internet and try again.'
      );
      setSubmitState('error');
      triggerErrorShake();
      return;
    }

    setSubmitErrorDetail(null);
    setSubmitState('sending');

    try {
      const cleanEmail = values.email.trim();
      const cleanSubject = values.subject.trim();
      const cleanMessage = values.message.trim();

      const formData = new FormData();
      formData.append('email', cleanEmail);
      formData.append('subject', cleanSubject);
      formData.append('message', cleanMessage);

      if (isWeb3FormsEndpoint(jsonEndpoint)) {
        if (web3FormsKey) {
          formData.append('access_key', web3FormsKey);
        }
        formData.append('replyto', cleanEmail);
        formData.append('from_name', cleanEmail);
      } else {
        formData.append('_subject', `[GMS Website Enquiry] ${cleanSubject}`);
        formData.append('_replyto', cleanEmail);
        if (isFormSubmit) {
          formData.append('_template', 'table');
          formData.append('_captcha', 'false');
          formData.append('_honey', values.honeypot);
        }
      }

      if (attachment) {
        formData.append('attachment', attachment.file, attachment.file.name);
        setAttachmentStage('uploading');
        setUploadProgress(4);

        await uploadEnquiryWithAttachment(uploadEndpoint, formData, (pct) => {
          setUploadProgress(pct);
        });

        setAttachmentStage('ready');
        setUploadProgress(100);
        setSubmitState('sent');
        return;
      }

      await submitTextEnquiry(jsonEndpoint, formData);
      setSubmitState('sent');
    } catch (err) {
      if (attachment) {
        setAttachmentStage('ready');
        setUploadProgress(100);
      }
      setSubmitErrorDetail(
        err instanceof Error && err.message ? err.message : null
      );
      setSubmitState('error');
      triggerErrorShake();
    }
  };

  const handleResetEnquiry = () => {
    setValues({
      email: '',
      subject: '',
      message: '',
      honeypot: '',
    });
    setTouched({});
    setErrors({});
    setSubmitErrorDetail(null);
    handleRemoveAttachment();
    setSubmitState('idle');
  };

  const hasAttachmentBox = attachmentStage === 'preparing' || Boolean(attachment);
  const isSendDisabled =
    submitState === 'sending' ||
    submitState === 'sent' ||
    attachmentStage === 'preparing';

  const attachmentStatusLabel =
    attachmentStage === 'preparing'
      ? pendingFileMeta?.isImage
        ? 'Optimizing image...'
        : 'Preparing attachment...'
      : attachmentStage === 'uploading'
        ? uploadProgress >= 95
          ? 'Confirming delivery...'
          : 'Uploading attachment...'
        : 'Ready to send';

  const mailtoSubject = encodeURIComponent(
    values.subject.trim()
      ? `[GMS Enquiry] ${values.subject.trim()}`
      : 'Vessel Supply Enquiry'
  );
  const mailtoBodyLines = [
    values.message.trim(),
    values.email.trim() ? `\nReply to: ${values.email.trim()}` : '',
    attachment ? `\nAttachment to include: ${attachment.file.name}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const prefilledMailtoHref = `mailto:${opsEmail}?subject=${mailtoSubject}&body=${encodeURIComponent(
    mailtoBodyLines
  )}`;

  const handleFormPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || reduceMotion) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const el = formCardRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const px = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    const py = Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1);

    const relX = px * 2 - 1;
    const relY = py * 2 - 1;
    const maxTilt = 3.2;

    const rotateX = -relY * maxTilt;
    const rotateY = relX * maxTilt;
    const shadowX = -relX * 14;
    const shadowY = 24 - relY * 10;

    gsap.to(el, {
      rotateX,
      rotateY,
      scale: 1.012,
      y: -4,
      transformPerspective: 1100,
      boxShadow: `${shadowX.toFixed(1)}px ${shadowY.toFixed(1)}px 48px -10px rgba(8, 20, 32, 0.24), 0 12px 24px -6px rgba(14, 34, 51, 0.12)`,
      duration: 0.35,
      ease: 'power2.out',
      overwrite: 'auto',
    });

    if (formGlareRef.current) {
      const pctX = (px * 100).toFixed(1);
      const pctY = (py * 100).toFixed(1);
      formGlareRef.current.style.background = `radial-gradient(420px circle at ${pctX}% ${pctY}%, rgba(255, 255, 255, 0.85), rgba(224, 242, 254, 0.22) 42%, transparent 72%)`;
      gsap.to(formGlareRef.current, {
        autoAlpha: 1,
        duration: 0.25,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  const handleFormPointerLeave = () => {
    const el = formCardRef.current;
    if (el) {
      gsap.to(el, {
        rotateX: 0,
        rotateY: 0,
        scale: 1,
        y: 0,
        transformPerspective: 1100,
        boxShadow:
          '0 20px 40px -12px rgba(8, 20, 32, 0.14), 0 6px 16px -4px rgba(14, 34, 51, 0.08)',
        duration: 0.55,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    }
    if (formGlareRef.current) {
      gsap.to(formGlareRef.current, {
        autoAlpha: 0,
        duration: 0.4,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  return (
    <section
      id="contact"
      ref={sectionRef}
      data-nav-theme="light"
      className="relative w-full overflow-x-clip bg-sea-mist text-deep-hull border-t border-deep-hull/10 lg:min-h-[100dvh] flex flex-col justify-between"
    >
      <div className="flex-1 flex items-center pt-16 pb-6 sm:pt-20 lg:pt-[76px] lg:pb-4 px-5 sm:px-6 md:px-10 lg:px-12">
        <div className="mx-auto w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* Left Column: Editorial Heading, Structured Contact Channels & Company Logo */}
          <div ref={leftColRef} className="lg:col-span-6 flex flex-col justify-between">
            <div>
              <h2 className="font-display text-[clamp(2rem,2.9vw,2.75rem)] font-normal leading-[1.06] tracking-tight text-deep-hull text-balance">
                {contactCopy?.heading ?? "Let's Connect"}
              </h2>
              <p className="mt-2 max-w-[52ch] font-sans text-[14px] leading-relaxed text-deep-hull/72">
                {contactCopy?.reassurance}
              </p>

              {/* Structured Contact Channels */}
              <div className="mt-4 space-y-3">
              {/* 1. Office Address */}
              <div className="flex items-start gap-3.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[#163868] text-sea-salt shadow-hull"
                >
                  <MapPin size={18} weight="regular" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-sans text-[13.5px] font-semibold text-deep-hull">
                    {bandCopy?.col3_title ?? 'Office Address'}
                  </h3>
                  <p className="mt-0.5 max-w-[42ch] font-sans text-[13.5px] leading-relaxed text-deep-hull/75">
                    {headOffice?.address}
                  </p>
                </div>
              </div>

              {/* 2. Phone Lines */}
              <div className="flex items-start gap-3.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[#163868] text-sea-salt shadow-hull"
                >
                  <Phone size={18} weight="regular" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-sans text-[13.5px] font-semibold text-deep-hull">
                    {bandCopy?.col1_title ?? 'Phone Lines'}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {phones.map((phone, idx) => (
                      <span key={phone} className="inline-flex items-center gap-3">
                        <a
                          href={`tel:${phone.replace(/\s+/g, '')}`}
                          className="inline-flex items-center py-1 font-sans text-[13.5px] tabular-nums text-deep-hull/80 transition-colors duration-300 ease-out hover:text-[#00A9CE]"
                        >
                          {phone}
                        </a>
                        {idx < phones.length - 1 && (
                          <span
                            aria-hidden="true"
                            className="text-deep-hull/25 select-none"
                          >
                            |
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* 3. International Line */}
              <div className="flex items-start gap-3.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[#163868] text-sea-salt shadow-hull"
                >
                  <InternationalPhoneIcon size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-sans text-[13.5px] font-semibold text-deep-hull">
                    {bandCopy?.international_title ?? 'International Line'}
                  </h3>
                  <div className="mt-1">
                    <a
                      href={`tel:${internationalLine.replace(/\s+/g, '')}`}
                      className="inline-flex items-center py-1 font-sans text-[13.5px] tabular-nums text-deep-hull/80 transition-colors duration-300 ease-out hover:text-[#00A9CE]"
                    >
                      {internationalLine}
                    </a>
                  </div>
                </div>
              </div>

              {/* 4. Email Addresses */}
              <div className="flex items-start gap-3.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[#163868] text-sea-salt shadow-hull"
                >
                  <At size={18} weight="regular" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-sans text-[13.5px] font-semibold text-deep-hull">
                    {bandCopy?.col2_title ?? 'Email Addresses'}
                  </h3>
                  <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1">
                    {emails.map((email) => (
                      <a
                        key={email}
                        href={`mailto:${email}`}
                        className="inline-flex w-fit items-center py-1 font-sans text-[13.5px] text-deep-hull/80 transition-colors duration-300 ease-out hover:text-[#00A9CE]"
                      >
                        {email}
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            </div>

            {/* Company Logo & Membership Logos Row (full-color on mobile/tablet, centered on mobile) */}
            <div className="mt-5 pt-4 border-t border-deep-hull/10 flex flex-col sm:flex-row items-center justify-center sm:justify-between gap-3 sm:gap-4">
              <img
                src="/logos/logo-trans.png"
                alt={siteData?.website_info?.company_name ?? 'Global Marine Supplies'}
                className="h-11 sm:h-12 w-auto object-contain grayscale-0 opacity-100 lg:grayscale lg:opacity-75 transition-all duration-500 ease-out lg:hover:grayscale-0 lg:hover:opacity-100 select-none shrink-0"
                draggable={false}
              />

              {membershipLogos.length > 0 && (
                <div
                  aria-label="Certifications and industry memberships"
                  className="group/memberships ml-0 sm:ml-auto flex flex-wrap sm:flex-nowrap items-center justify-center sm:justify-end gap-2 sm:gap-2.5 py-1"
                >
                  {membershipLogos.map((item) => {
                    const lower = item.name.toLowerCase();
                    const isShipServe =
                      lower.includes('ship') || item.logo.includes('Ship-Serve');
                    const isIssa = lower.includes('issa');
                    const trimClass = isIssa ? '-mx-1' : '';

                    return (
                      <img
                        key={item.name}
                        src={item.logo}
                        alt={item.name}
                        title={item.name}
                        draggable={false}
                        className={`${
                          isShipServe ? 'h-4 sm:h-5' : 'h-6 sm:h-7'
                        } w-auto object-contain select-none grayscale-0 opacity-100 lg:grayscale lg:opacity-75 transition-all duration-500 ease-out lg:group-hover/memberships:grayscale-0 lg:group-hover/memberships:opacity-100 ${trimClass}`}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Elevated White Enquiry Form Card */}
          <div ref={rightColRef} className="lg:col-span-6 flex">
            <div
              ref={formCardRef}
              onPointerMove={handleFormPointerMove}
              onPointerLeave={handleFormPointerLeave}
              style={{
                transformStyle: 'preserve-3d',
                boxShadow:
                  '0 20px 40px -12px rgba(8, 20, 32, 0.14), 0 6px 16px -4px rgba(14, 34, 51, 0.08)',
              }}
              className="relative overflow-hidden w-full h-full rounded-[20px] bg-white text-deep-hull p-5 sm:p-6 border border-harbour-mist/90 flex flex-col will-change-transform"
            >
              {/* Cursor-tracking hover glare */}
              <div
                ref={formGlareRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-30 opacity-0 mix-blend-soft-light"
              />
              <h3 className="font-display text-[22px] lg:text-[26px] font-normal leading-tight tracking-tight text-deep-hull">
                {contactCopy?.form_title ?? 'How Can We Help You?'}
              </h3>

              <form
                onSubmit={handleSubmit}
                noValidate
                className="mt-3.5 flex-1 flex flex-col gap-3"
              >

                {/* Hidden Honeypot Field */}
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="gms-vessel-fax">Leave this field blank</label>
                  <input
                    id="gms-vessel-fax"
                    name="_honey"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={values.honeypot}
                    onChange={(e) => handleFieldChange('honeypot', e.target.value)}
                  />
                </div>

                {/* Row 1: Email & Subject side by side */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="contact-email"
                      className="block font-sans text-[12px] font-medium text-deep-hull/80 mb-1"
                    >
                      {fieldsCopy?.email_label}
                    </label>
                    <input
                      ref={emailInputRef}
                      id="contact-email"
                      name="email"
                      type="email"
                      required
                      value={values.email}
                      onChange={(e) => handleFieldChange('email', e.target.value)}
                      onBlur={() => handleFieldBlur('email')}
                      placeholder={fieldsCopy?.email_placeholder}
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={
                        errors.email ? 'contact-email-error' : undefined
                      }
                      className={`w-full min-h-[44px] rounded-[10px] border bg-sea-salt/70 px-3 py-2 font-sans text-base md:text-[13.5px] leading-normal text-deep-hull placeholder:font-sans placeholder:text-base md:placeholder:text-[13.5px] placeholder:text-deep-hull/40 transition-colors duration-200 focus:bg-white ${
                        errors.email
                          ? 'border-red-600'
                          : 'border-harbour-mist focus:border-signal-blue'
                      }`}
                    />
                    {errors.email && (
                      <p
                        id="contact-email-error"
                        role="alert"
                        className="mt-0.5 text-[11px] leading-tight text-red-700"
                      >
                        {errors.email}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="contact-subject"
                      className="block font-sans text-[12px] font-medium text-deep-hull/80 mb-1"
                    >
                      {fieldsCopy?.subject_label ?? 'Subject'}
                    </label>
                    <input
                      id="contact-subject"
                      name="subject"
                      type="text"
                      required
                      value={values.subject}
                      onChange={(e) => handleFieldChange('subject', e.target.value)}
                      onBlur={() => handleFieldBlur('subject')}
                      placeholder={fieldsCopy?.subject_placeholder ?? 'Vessel name, port of call/country'}
                      aria-invalid={Boolean(errors.subject)}
                      aria-describedby={
                        errors.subject ? 'contact-subject-error' : undefined
                      }
                      className={`w-full min-h-[44px] rounded-[10px] border bg-sea-salt/70 px-3 py-2 font-sans text-base md:text-[13.5px] leading-normal text-deep-hull placeholder:font-sans placeholder:text-base md:placeholder:text-[13.5px] placeholder:text-deep-hull/40 transition-colors duration-200 focus:bg-white ${
                        errors.subject
                          ? 'border-red-600'
                          : 'border-harbour-mist focus:border-signal-blue'
                      }`}
                    />
                    {errors.subject && (
                      <p
                        id="contact-subject-error"
                        role="alert"
                        className="mt-0.5 text-[11px] leading-tight text-red-700"
                      >
                        {errors.subject}
                      </p>
                    )}
                  </div>
                </div>

                {/* Row 2: Message / RFQ Details */}
                <div className="flex-1 flex flex-col">
                  <label
                    htmlFor="contact-message"
                    className="block font-sans text-[12px] font-medium text-deep-hull/80 mb-1"
                  >
                    {fieldsCopy?.message_label}
                  </label>
                  <textarea
                    id="contact-message"
                    name="message"
                    rows={4}
                    required
                    value={values.message}
                    onChange={(e) => handleFieldChange('message', e.target.value)}
                    onBlur={() => handleFieldBlur('message')}
                    placeholder={fieldsCopy?.message_placeholder}
                    aria-invalid={Boolean(errors.message)}
                    aria-describedby={
                      errors.message ? 'contact-message-error' : undefined
                    }
                    className={`flex-1 w-full min-h-[112px] rounded-[10px] border bg-sea-salt/70 px-3 py-2.5 font-sans text-base md:text-[13.5px] leading-normal text-deep-hull placeholder:font-sans placeholder:text-base md:placeholder:text-[13.5px] placeholder:text-deep-hull/40 transition-colors duration-200 focus:bg-white resize-none ${
                      errors.message
                        ? 'border-red-600'
                        : 'border-harbour-mist focus:border-signal-blue'
                    }`}
                  />
                  {errors.message && (
                    <p
                      id="contact-message-error"
                      role="alert"
                      className="mt-0.5 text-[11px] leading-tight text-red-700"
                    >
                      {errors.message}
                    </p>
                  )}
                </div>

              {/* Row 4: Optional Attach a File Control */}
              <div>
                <input
                  ref={fileInputRef}
                  id="contact-attachment"
                  name="attachment"
                  type="file"
                  accept=".pdf,.xls,.xlsx,.csv,.doc,.docx,.jpg,.jpeg,.png,.webp"
                  onChange={handleFileChange}
                  disabled={submitState === 'sending' || submitState === 'sent'}
                  className="sr-only"
                />

                {!hasAttachmentBox ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed border-deep-hull/20 bg-sea-salt/60 px-3 py-1">
                    <label
                      htmlFor="contact-attachment"
                      className="inline-flex min-h-[44px] items-center gap-1.5 font-sans text-[12px] font-medium text-signal-blue transition-colors duration-300 ease-out hover:text-[#00A9CE] cursor-pointer"
                    >
                      <Paperclip size={14} weight="regular" />
                      <span>{fieldsCopy?.attachment_label}</span>
                    </label>
                    <span className="font-sans text-[11px] text-deep-hull/55">
                      {fieldsCopy?.attachment_hint}
                    </span>
                  </div>
                ) : (
                  <div className="rounded-[10px] border border-deep-teal/35 bg-sea-salt px-3 py-2 text-[12px] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="truncate font-medium text-deep-hull">
                          {attachment?.file.name ?? pendingFileMeta?.name}
                        </span>
                        {attachment && (
                          <span className="shrink-0 font-sans text-[11px] tabular-nums text-deep-hull/55">
                            {formatFileSize(attachment.file.size)}
                            {attachment.optimized
                              ? ` (from ${formatFileSize(attachment.originalSize)})`
                              : ''}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveAttachment}
                        disabled={submitState === 'sending'}
                        aria-label={fieldsCopy?.attachment_remove_label}
                        className="shrink-0 inline-flex min-h-[40px] items-center gap-1 rounded px-2.5 py-1 text-deep-hull/70 hover:text-red-700 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                      >
                        <X size={13} />
                        <span>{fieldsCopy?.attachment_remove_label}</span>
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-deep-hull/65">
                        <span>{attachmentStatusLabel}</span>
                        <span className="tabular-nums font-medium">
                          {attachmentStage === 'ready'
                            ? '100%'
                            : `${uploadProgress}%`}
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={attachmentStatusLabel}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={
                          attachmentStage === 'ready' ? 100 : uploadProgress
                        }
                        className="h-[3px] w-full overflow-hidden rounded-full bg-harbour-mist/80"
                      >
                        <div
                          className={`h-full w-full origin-left ${
                            reduceMotion ? '' : 'transition-transform duration-150 ease-out'
                          } ${
                            attachmentStage === 'ready'
                              ? 'bg-deep-teal'
                              : 'bg-signal-blue'
                          }`}
                          style={{
                            transform: `scaleX(${
                              attachmentStage === 'ready'
                                ? 1
                                : Math.max(0, Math.min(100, uploadProgress)) / 100
                            })`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {errors.attachment && (
                  <p role="alert" className="mt-1 text-[11px] leading-tight text-red-700">
                    {errors.attachment}
                  </p>
                )}
              </div>

              {/* Multi-State Submit CTA */}
              <div className="pt-0.5 flex flex-col items-center">
                <button
                  ref={submitBtnRef}
                  type="submit"
                  disabled={isSendDisabled}
                  aria-busy={
                    submitState === 'sending' || attachmentStage === 'preparing'
                  }
                  onMouseDown={() => {
                    if (!isSendDisabled) setIsPressed(true);
                  }}
                  onMouseUp={() => setIsPressed(false)}
                  onMouseLeave={() => setIsPressed(false)}
                  style={{
                    transform: isPressed && !isSendDisabled ? 'scale(0.985)' : 'scale(1)',
                  }}
                  className={`relative flex h-12 md:h-[44px] items-center justify-center overflow-hidden bg-deep-hull text-sea-salt font-sans text-[13.5px] font-medium shadow-hull transition-all duration-300 disabled:cursor-not-allowed ${
                    submitState === 'sending'
                      ? 'w-12 md:w-[44px] rounded-full'
                      : attachmentStage === 'preparing'
                        ? 'w-full rounded-[10px] opacity-55'
                        : 'w-full rounded-[10px] hover:bg-signal-blue disabled:hover:bg-deep-hull'
                  }`}
                >
                  {submitState === 'sending' ? (
                    <>
                      <span className="sr-only">
                        {submitCopy?.sending_label}
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin rounded-full border-2 border-sea-salt/30 border-t-sea-salt"
                      />
                    </>
                  ) : submitState === 'sent' ? (
                    <span className="inline-flex items-center gap-2">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                        className="h-4 w-4 stroke-sea-salt stroke-[2.5]"
                      >
                        <path
                          ref={checkPathRef}
                          d="M 5 13 L 10 18 L 19 6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>{submitCopy?.sent_label}</span>
                    </span>
                  ) : (
                    <span>{submitCopy?.idle_label}</span>
                  )}
                </button>

                {submitState === 'sending' && isSlowRelay && (
                  <p className="mt-2 font-sans text-[11.5px] text-deep-hull/65 text-center">
                    Waiting for mail relay response...
                  </p>
                )}
              </div>

              {/* Screen-Reader Live Region for Sent / Error States */}
              {(submitState === 'sent' || submitState === 'error') && (
                <div aria-live="polite" className="space-y-1.5">
                  {submitState === 'sent' && (
                    <div className="rounded-[10px] bg-sea-salt border border-harbour-mist p-3 text-[12px] text-deep-hull space-y-1.5">
                      <p className="leading-relaxed">
                        {submitCopy?.sent_confirmation}
                      </p>
                      <button
                        type="button"
                        onClick={handleResetEnquiry}
                        className="inline-flex min-h-[44px] items-center font-medium text-signal-blue transition-colors duration-300 ease-out hover:text-[#00A9CE] underline underline-offset-4"
                      >
                        {submitCopy?.reset_label}
                      </button>
                    </div>
                  )}

                  {submitState === 'error' && (
                    <div
                      role="alert"
                      className="rounded-[10px] border border-red-600/30 bg-red-50 p-3 text-[12px] text-red-900 space-y-2"
                    >
                      <p className="leading-relaxed">
                        {submitErrorDetail ?? submitCopy?.error_message}{' '}
                        <a
                          href={`mailto:${opsEmail}`}
                          className="font-medium underline"
                        >
                          {opsEmail}
                        </a>
                        .
                      </p>
                      <div>
                        <a
                          href={prefilledMailtoHref}
                          className="inline-flex items-center font-medium text-deep-hull underline underline-offset-4 hover:text-signal-blue transition-colors"
                        >
                          Open pre-filled enquiry in email app
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* Integrated Interactive Ocean Footer */}
      <Footer />
    </section>
  );
}

export default Contact;
