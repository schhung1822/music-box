import type { Metadata } from "next";
import { PhoneStudio } from "@/components/PhoneStudio";

export const metadata: Metadata = {
  title: "Khoảng lặng — Quay trang web trên iPhone 12 Pro Max",
  description: "Dán một liên kết để mở trang web trong khung iPhone 12 Pro Max, rồi ghi lại trải nghiệm trên di động thành video.",
};

export default function PhonePage() {
  return <PhoneStudio />;
}
