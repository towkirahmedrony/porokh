# Feature Flags (student side)

কোনো নতুন feature সব student-কে একসাথে না দেখিয়ে, Admin Panel থেকে
সুইচ On/Off করে চালু/বন্ধ করা যায়। এই কোডটা website আর Android OTA app —
দুটাতেই চলে, কারণ দুটাই এই একই codebase থেকে বান্ডল হয়।

## কীভাবে কাজ করে

1. Admin Panel-এ flag বানানো হয় (name + কারা দেখবে: batch/goal/group/%)
2. App চালু হলে `GET /api/v1/enterprise/feature-flags/me` থেকে server
   বলে দেয় এই student-এর জন্য কোন flag On
3. Feature ওই উত্তর দেখে দেখায় বা লুকায়

সব নিয়ম (batch মিল, group মিল, gradual rollout %) server-এই হিসাব হয়।
Student app শুধু ফলাফলটা জিজ্ঞেস করে।

## ব্যবহার

Hook দিয়ে:

```tsx
import { useFeatureFlag } from '@/features/feature-flags/hooks/useFeatureFlags';

const showExam = useFeatureFlag('exam_module');
if (!showExam) return null;
```

Gate component দিয়ে:

```tsx
import { FeatureFlagGate } from '@/features/feature-flags/components/FeatureFlagGate';

<FeatureFlagGate flag="exam_module" fallback={<ComingSoon />}>
  <ExamModule />
</FeatureFlagGate>
```

## খেয়াল রাখো

- Flag On না হলে, login না থাকলে, বা network না থাকলে — feature
  **দেখাবে না** (fail-closed)। নতুন feature-এর জন্য এটাই নিরাপদ।
- Android app-এর user-রা এই logic পাবে পরের **OTA update**-এ।
  Website-এ পাবে সাথে সাথে (নতুন deploy-এর পর)।
- Flag-এর সুইচটা Admin Panel থেকে বদলালেই (On/Off) app-এ
  পরের বার data refresh হলে (~৫ মিনিট) কার্যকর হয় — নতুন OTA লাগে না।
