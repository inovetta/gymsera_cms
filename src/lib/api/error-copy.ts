/**
 * Shared error copy table client resolver (spec §4.2).
 */
import { validationFieldNames } from './validation-fields'

export interface ErrorCopyEntry {
  en: string
  ur: string
  ar: string
  action: 'open_upsell' | 'retry' | 'contact_owner' | 'none'
}

export const ERROR_COPY_FALLBACK: Record<string, ErrorCopyEntry> = {
  branch_limit_reached: {
    en: 'You have reached the maximum number of branches allowed by your current plan.',
    ur: 'آپ کے موجودہ پلان میں برانچز کی مقرر کردہ حد ختم ہو چکی ہے۔',
    ar: 'لقد وصلت إلى الحد الأقصى لعدد الفروع المسموح به في خطتك الحالية.',
    action: 'open_upsell',
  },
  account_over_quota: {
    en: 'Your account is over its branch quota. Upgrade your plan to add or activate more branches.',
    ur: 'آپ کا اکاؤنٹ برانچ کوٹہ سے تجاوز کر گیا ہے۔ مزید برانچز شامل کرنے کے لیے اپنا پلان اپ گریڈ کریں۔',
    ar: 'حسابك تجاوز الحصة المسموح بها من الفروع. قم بترقية خطتك لإضافة فروع إضافية.',
    action: 'open_upsell',
  },
  // P5b (R-81, NEW-167): the API's own copy (gymsera_be src/constants/error-copy.js).
  // Contract v2 §6: was `last_branch_in_organization`.
  last_branch_in_business: {
    en: 'This is the last branch of its business. Deleting it also deletes the business.',
    ur: 'یہ اس بزنس کی آخری برانچ ہے۔ اسے حذف کرنے سے بزنس بھی حذف ہو جائے گا۔',
    ar: 'هذا هو آخر فرع في هذا النشاط التجاري. حذفه يحذف النشاط التجاري أيضًا.',
    action: 'none',
  },
  // Contract v2 §6 (new): a branch into a business that is still under review (enterprise §2.2).
  business_not_approved: {
    en: 'This business is still under review. You can add branches once it is approved.',
    ur: 'یہ بزنس ابھی زیرِ جائزہ ہے۔ منظوری کے بعد آپ برانچز شامل کر سکیں گے۔',
    ar: 'هذا النشاط التجاري لا يزال قيد المراجعة. يمكنك إضافة فروع بعد الموافقة عليه.',
    action: 'none',
  },
  // Contract v2 §6 (new): approve without proof of premises or 3 photos; the list is in `data.missing`.
  business_requirements_missing: {
    en: 'This business cannot be approved yet: proof of premises and at least 3 photos are needed.',
    ur: 'یہ بزنس ابھی منظور نہیں ہو سکتا: جگہ کا ثبوت اور کم از کم 3 تصاویر درکار ہیں۔',
    ar: 'لا يمكن الموافقة على هذا النشاط التجاري بعد: يلزم إثبات المقر و3 صور على الأقل.',
    action: 'none',
  },
  // Enterprise D11: Verify needs an uploaded registration document.
  registration_missing: {
    en: 'Upload a business registration document first.',
    ur: 'پہلے بزنس رجسٹریشن کی دستاویز اپ لوڈ کریں۔',
    ar: 'ارفع وثيقة تسجيل النشاط التجاري أولاً.',
    action: 'none',
  },
  branch_delete_blocked: {
    en: 'This branch still has active members, upcoming bookings or payments to settle. Settle them or wait until they end, or pause the branch instead.',
    ur: 'اس برانچ میں ابھی فعال ممبرز، آنے والی بکنگز یا زیرِ التوا ادائیگیاں موجود ہیں۔ پہلے انہیں نمٹائیں یا ان کے ختم ہونے کا انتظار کریں، یا اس کے بجائے برانچ کو روک دیں۔',
    ar: 'لا يزال لدى هذا الفرع أعضاء نشطون أو حجوزات قادمة أو مدفوعات معلقة. قم بتسويتها أو انتظر حتى تنتهي، أو أوقف الفرع مؤقتًا بدلاً من ذلك.',
    action: 'none',
  },
  organization_delete_blocked: {
    en: 'Some branches in this organization still have active members, upcoming bookings or payments to settle. Settle them or wait until they end, or pause those branches instead.',
    ur: 'اس تنظیم کی کچھ برانچز میں ابھی فعال ممبرز، آنے والی بکنگز یا زیرِ التوا ادائیگیاں موجود ہیں۔ پہلے انہیں نمٹائیں یا ان کے ختم ہونے کا انتظار کریں، یا ان برانچز کو روک دیں۔',
    ar: 'لا تزال بعض فروع هذه المنظمة تضم أعضاء نشطين أو حجوزات قادمة أو مدفوعات معلقة. قم بتسويتها أو انتظر حتى تنتهي، أو أوقف تلك الفروع مؤقتًا بدلاً من ذلك.',
    action: 'none',
  },
  // Phase 7 P4 / P8 (BUG-05, NEW-146, NEW-147): plans travellers can see.
  last_visible_plan: {
    en: 'Travellers must always see at least one plan at each branch. Show another plan first, then hide this one.',
    ur: 'مسافروں کو ہر برانچ میں کم از کم ایک پلان نظر آنا ضروری ہے۔ پہلے کوئی اور پلان دکھائیں، پھر اسے چھپائیں۔',
    ar: 'يجب أن يرى المسافرون خطة واحدة على الأقل في كل فرع. اعرض خطة أخرى أولاً، ثم أخفِ هذه الخطة.',
    action: 'none',
  },
  visible_plan_required: {
    en: 'Turn on "Show to Travellers" for at least one plan, then try again.',
    ur: 'کم از کم ایک پلان کے لیے "مسافروں کو دکھائیں" آن کریں، پھر دوبارہ کوشش کریں۔',
    ar: 'فعّل "إظهار للمسافرين" لخطة واحدة على الأقل، ثم حاول مرة أخرى.',
    action: 'none',
  },
  // Contract v2 §6: was `organization_needs_branch`.
  business_needs_branch: {
    en: 'A business needs its first branch. Add the branch with its plans.',
    ur: 'ہر بزنس کی پہلی برانچ ضروری ہے۔ برانچ اس کے پلانز کے ساتھ شامل کریں۔',
    ar: 'يحتاج كل نشاط تجاري إلى فرعه الأول. أضف الفرع مع خططه.',
    action: 'none',
  },
  iap_subscription_active: {
    en: 'This plan is billed through Apple or Google Play. Manage or cancel it through the store.',
    ur: 'یہ پلان ایپل یا گوگل پلے کے ذریعے بل کیا جاتا ہے۔ براہ کرم اسٹور کے ذریعے اس کا نظم کریں۔',
    ar: 'تتم فوترة هذه الخطة من خلال Apple أو Google Play. يمكنك إدارتها أو إلغاؤها من متجر التطبيقات.',
    action: 'none',
  },
  branch_status_immutable_here: {
    en: 'Branch status cannot be changed directly. Use the proper lifecycle actions (delete or restore).',
    ur: 'برانچ کی حیثیت براہ راست تبدیل نہیں کی جا سکتی۔ مناسب کارروائی (حذف یا بحال) کا استعمال کریں۔',
    ar: 'لا يمكن تغيير حالة الفرع مباشرة. استخدم الإجراء المناسب (حذف أو استعادة).',
    action: 'none',
  },
  store_subscription_active: {
    en: 'An active store subscription exists. Please cancel it in your Apple or Google account before deleting.',
    ur: 'ایک فعال اسٹور سبسکرپشن موجود ہے۔ اکاؤنٹ حذف کرنے سے پہلے اسے ایپل یا گوگل میں منسوخ کریں۔',
    ar: 'يوجد اشتراك نشط عبر المتجر. يرجى إلغاؤه من حساب Apple أو Google الخاص بك قبل الحذف.',
    action: 'none',
  },
  no_deletion_pending: {
    en: 'No deletion request is pending for this account.',
    ur: 'اس اکاؤنٹ کے لیے حذف کرنے کی کوئی زیر التواء درخواست نہیں ہے۔',
    ar: 'لا يوجد طلب حذف معلق لهذا الحساب.',
    action: 'none',
  },
  deletion_window_ended: {
    en: 'The 30-day grace period for undoing deletion has expired.',
    ur: 'حذف منسوخ کرنے کی 30 دن کی مہلت ختم ہو چکی ہے۔',
    ar: 'انتهت فترة السماح البالغة 30 يوماً للتراجع عن الحذف.',
    action: 'none',
  },
  account_pending_deletion: {
    en: 'Your account is scheduled for deletion. Cancel the deletion to keep using GymsEra.',
    ur: 'آپ کا اکاؤنٹ حذف کرنے کے لیے مقرر ہے۔ جمز ایرا کا استعمال جاری رکھنے کے لیے حذف کا عمل منسوخ کریں۔',
    ar: 'حسابك مجدول للحذف. قم بإلغاء الحذف للاستمرار في استخدام GymsEra.',
    action: 'none',
  },
  ledger_day_closed: {
    en: 'This ledger day is closed. Payments for this date cannot be modified.',
    ur: 'لیجر کا یہ دن بند ہو چکا ہے۔ اس تاریخ کی ادائیگیوں میں ترمیم نہیں کی جا سکتی۔',
    ar: 'تم إغلاق دفتر اليومية لهذا اليوم. لا يمكن تعديل المدفوعات المسجلة لهذا التاريخ.',
    action: 'none',
  },
  reauth_required: {
    en: 'Please confirm your password to complete this sensitive action.',
    ur: 'اس حساس کارروائی کو مکمل کرنے کے لیے براہ کرم اپنے پاس ورڈ کی تصدیق کریں۔',
    ar: 'يرجى تأكيد كلمة المرور الخاصة بك لإتمام هذا الإجراء الحساس.',
    action: 'none',
  },
  invalid_credentials: {
    en: 'Invalid email or password.',
    ur: 'غلط ای میل یا پاس ورڈ۔',
    ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    action: 'retry',
  },
  branch_billing_locked: {
    en: 'This branch is locked due to plan limits. Upgrade your plan to restore full access.',
    ur: 'پلان کی حد کی وجہ سے یہ برانچ لاک ہے۔ مکمل رسائی بحال کرنے کے لیے اپنا پلان اپ گریڈ کریں۔',
    ar: 'هذا الفرع مغلق بسبب قيود الخطة. قم بترقية خطتك لاستعادة الوصول الكامل.',
    action: 'open_upsell',
  },
  member_checkin_grace_expired: {
    en: 'The check-in grace period for this branch has expired.',
    ur: 'اس برانچ کے لیے چیک اِن کی رعایتی مدت ختم ہو چکی ہے۔',
    ar: 'انتهت فترة السماح لتسجيل الدخول في هذا الفرع.',
    action: 'open_upsell',
  },
  subscription_owned_by_other_account: {
    en: 'This subscription is already linked to another GymsEra account.',
    ur: 'یہ سبسکرپشن پہلے ہی دوسرے جمز ایرا اکاؤنٹ سے منسلک ہے۔',
    ar: 'هذا الاشتراك مرتبط بالفعل بحساب GymsEra آخر.',
    action: 'contact_owner',
  },
  duplicate_billing: {
    en: 'A superseded subscription is still billing at the store. Please manage your store subscriptions.',
    ur: 'پچھلی سبسکرپشن اب بھی بل ہو رہی ہے۔ براہ کرم اپنے اسٹور میں سبسکرپشن کا انتظام کریں۔',
    ar: 'لا تزال خطة سابقة تتم فوترتها عبر متجر التطبيقات. يرجى إدارتها من متجر التطبيقات.',
    action: 'contact_owner',
  },
  cross_provider_blocked: {
    en: 'You already have an active subscription on another platform. Please manage your existing subscription before switching.',
    ur: 'آپ کی سبسکرپشن پہلے ہی دوسرے پلیٹ فارم پر فعال ہے۔ نیا پلان خریدنے سے پہلے پرانی سبسکرپشن کا انتظام کریں۔',
    ar: 'لديك بالفعل اشتراك نشط على منصة أخرى. يرجى إدارة اشتراكك الحالي قبل التبديل.',
    action: 'contact_owner',
  },
  validation_error: {
    en: 'Some information you entered is invalid. Please review and correct it.',
    ur: 'درج کردہ معلومات درست نہیں ہے۔ براہ کرم جانچ پڑتال کریں۔',
    ar: 'بعض المعلومات المدخلة غير صحيحة. يرجى المراجعة والتصحيح.',
    action: 'retry',
  },
  // G16: was `tenant_not_active`.
  organization_not_active: {
    en: 'Your gym is not live yet. Finish setting it up to use this.',
    ur: 'آپ کا جم ابھی فعال نہیں ہوا۔ اسے استعمال کرنے کے لیے سیٹ اپ مکمل کریں۔',
    ar: 'ناديك الرياضي غير مفعّل بعد. أكمل إعداده لاستخدام هذه الميزة.',
    action: 'none',
  },
  // G16: was `missing_tenant_context`.
  missing_organization_context: {
    en: 'Choose a gym to continue.',
    ur: 'جاری رکھنے کے لیے ایک جم منتخب کریں۔',
    ar: 'اختر نادياً رياضياً للمتابعة.',
    action: 'none',
  },
  // Phase 7 P2 (BUG-11): the gym's own database could not be reached.
  tenant_unavailable: {
    en: 'We could not load your gym right now. Please try again.',
    ur: 'ہم اس وقت آپ کا جم لوڈ نہیں کر سکے۔ براہ کرم دوبارہ کوشش کریں۔',
    ar: 'تعذّر تحميل ناديك الرياضي الآن. يرجى المحاولة مرة أخرى.',
    action: 'retry',
  },
  // Phase 7 P2 (NEW-113): approval needs a real city.
  city_required: {
    en: 'This gym has no city yet. Set its city, then approve it.',
    ur: 'اس جم کا شہر ابھی درج نہیں ہے۔ پہلے شہر درج کریں، پھر منظور کریں۔',
    ar: 'لم تُحدَّد مدينة لهذا النادي بعد. حدّد المدينة ثم وافق عليه.',
    action: 'none',
  },
  // Contract v2 §6: was `tenant_not_found`.
  organization_not_found: {
    en: 'Organization not found or not active.',
    ur: 'ادارہ نہیں ملا یا غیر فعال ہے۔',
    ar: 'المؤسسة غير موجودة أو غير نشطة.',
    action: 'none',
  },
  unauthorized: {
    en: 'You are not signed in or your session has expired. Please sign in again.',
    ur: 'آپ لاگ ان نہیں ہیں یا آپ کا سیشن ختم ہو چکا ہے۔ براہ کرم دوبارہ لاگ ان کریں۔',
    ar: 'لم يتم تسجيل دخولك أو انتهت جلستك. يرجى تسجيل الدخول مرة أخرى.',
    action: 'retry',
  },
  token_expired: {
    en: 'Your session token has expired. Please refresh your session or sign in again.',
    ur: 'آپ کا سیشن ٹوکن ختم ہو چکا ہے۔ براہ کرم دوبارہ لاگ ان کریں۔',
    ar: 'انتهت صلاحية رمز الجلسة. يرجى تسجيل الدخول مرة أخرى.',
    action: 'retry',
  },
  token_revoked: {
    en: 'Your session has been signed out or revoked. Please sign in again.',
    ur: 'آپ کا سیشن ختم کر دیا گیا ہے۔ براہ کرم دوبارہ لاگ ان کریں۔',
    ar: 'تم إلغاء الجلسة. يرجى تسجيل الدخول مرة أخرى.',
    action: 'retry',
  },
  forbidden: {
    en: 'You do not have permission to perform this action.',
    ur: 'آپ کو یہ کارروائی کرنے کی اجازت نہیں ہے۔',
    ar: 'ليس لديك الإذن للقيام بهذا الإجراء.',
    action: 'none',
  },
  not_found: {
    en: 'The requested resource was not found.',
    ur: 'درخواست کردہ ریکارڈ نہیں ملا۔',
    ar: 'المورد المطلوب غير موجود.',
    action: 'none',
  },
  conflict: {
    en: 'A record with this information already exists or has been modified.',
    ur: 'اس معلومات کے ساتھ ریکارڈ پہلے سے موجود ہے یا تبدیل ہو چکا ہے۔',
    ar: 'يوجد سجل بهذه البيانات بالفعل أو تم تعديله.',
    action: 'retry',
  },
  request_in_progress: {
    en: 'A request with this idempotency key is already in progress. Please wait.',
    ur: 'اس کلید کے ساتھ درخواست پر پہلے سے عمل جاری ہے۔ براہ کرم انتظار کریں۔',
    ar: 'الطلب قيد المعالجة بالفعل. يرجى الانتظار.',
    action: 'retry',
  },
  idempotency_key_reuse: {
    en: 'This idempotency key was previously used with a different request payload.',
    ur: 'یہ آئیڈیمپوٹینسی کلید پہلے مختلف ڈیٹا کے ساتھ استعمال ہو چکی ہے۔',
    ar: 'تم استخدام مفتاح عدم التكرار هذا مسبقاً مع حمولة مختلفة.',
    action: 'none',
  },
  rate_limit_exceeded: {
    en: 'Too many requests. Please wait a moment before trying again.',
    ur: 'بہت زیادہ درخواستیں۔ براہ کرم کچھ دیر بعد کوشش کریں۔',
    ar: 'طلبات كثيرة جداً. يرجى الانتظار لحظة والمحاولة لاحقاً.',
    action: 'retry',
  },
  internal_error: {
    en: 'An unexpected server error occurred. Please try again later.',
    ur: 'سرور کی غیر متوقع خرابی۔ براہ کرم کچھ دیر بعد کوشش کریں۔',
    ar: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقاً.',
    action: 'retry',
  },
  request_timeout: {
    en: 'The server took too long to process your request. Please try again.',
    ur: 'سرور کو آپ کی درخواست پر عمل کرنے میں بہت وقت لگا۔ براہ کرم دوبارہ کوشش کریں۔',
    ar: 'استغرق الخادم وقتاً أطول من المتوقع لمعالجة طلبك. يرجى المحاولة مرة أخرى.',
    action: 'retry',
  },
}

/** The shared sentence for a code; a validation refusal also names its fields (NEW-401). */
export function errorCopy(code: string, error: unknown, locale: 'en' | 'ur' | 'ar' = 'en'): string {
  const entry = ERROR_COPY_FALLBACK[code]
  const text = entry[locale] || entry.en
  const fields = code === 'validation_error'
    ? validationFieldNames((error as { response?: { data?: unknown } })?.response?.data)
    : ''
  return fields && locale === 'en' ? `${text} Fields: ${fields}.` : text
}

export function resolveApiError(error: unknown, locale: 'en' | 'ur' | 'ar' = 'en'): {
  code: string | null
  message: string
  action: 'open_upsell' | 'retry' | 'contact_owner' | 'none'
  requestId: string | null
} {
  const err = error as {
    response?: {
      data?: {
        message?: string
        code?: string
        error?: { code?: string; message?: string; details?: unknown; requestId?: string }
        requestId?: string
        errors?: Array<{ field?: string; message?: string }>
      }
      headers?: Record<string, string>
    }
    message?: string
  }

  const data = err?.response?.data
  const code = data?.error?.code || data?.code || null
  const requestId = data?.error?.requestId || data?.requestId || err?.response?.headers?.['x-request-id'] || null

  const fallbackMsg =
    (data?.errors && data.errors.length > 0 ? data.errors.map((e) => e.message || e.field).join(', ') : null) ||
    data?.error?.message ||
    data?.message ||
    err?.message ||
    'An unexpected error occurred.'

  if (code && ERROR_COPY_FALLBACK[code]) {
    const entry = ERROR_COPY_FALLBACK[code]
    return {
      code,
      message: errorCopy(code, error, locale),
      action: entry.action,
      requestId,
    }
  }

  return {
    code,
    message: fallbackMsg,
    action: 'none',
    requestId,
  }
}
