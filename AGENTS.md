<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## حصى — تعليمات التطوير والأمان

- المصدر في هذا المجلد. واجهة المهام في `app/task-app.tsx`، واجهات API في `app/api/`، والتخزين المحلي في `lib/`. بيانات المستخدم ليست جزءًا من المصدر.
- لا تضع أسرارًا أو رموز وصول أو ملفات إعداد فعلية أو مفاتيح أو قواعد بيانات أو مرفقات أو نسخًا احتياطية داخل المشروع أو Git أو السجلات أو رسائل الالتزام. استخدم ملفات خاصة خارج المجلد، واحتفظ في `.env.example` بقيم توضيحية فقط.
- المستودع عام. راجع كل الملفات والتغييرات وفحص الأسرار قبل أي رفع؛ لا تعتبر `.gitignore` ضمانًا كافيًا. توقف عند وجود نتيجة مشبوهة أو فشل الفحص أو تضارب مع تغييرات بعيدة.
- لا تمسح بيانات أو مفاتيح أو نسخًا احتياطية، ولا تنفذ migrations على الإنتاج دون نسخة احتياطية موثقة وخطة استعادة. اختبر أولًا على بيانات معزولة.
- راجع `README.md` للتشغيل المستقل. موقع الإنتاج وإعداداته الفعلية منفصلان عن هذه الملفات. بناء صورة لا ينشرها تلقائيًا.
- اختبر التغيير وراجع الحالة قبل النشر. لا ترفع تغييرات الآخرين دون التحقق من أنها مقصودة وآمنة للنشر العام.
