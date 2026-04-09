export type Sport = 'football' | 'cricket';
export type BookingType = 'half' | 'full';
export type BookingPart = 'A' | 'B' | 'Full';
export type BookingStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type PaymentStatus = 'pending' | 'advance_paid' | 'fully_paid';

export interface Booking {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  sport: Sport;
  type: BookingType;
  part: BookingPart;
  date: string; // ISO date string (YYYY-MM-DD)
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  advanceAmount: number;
  totalAmount: number;
  createdAt: number;
}

export interface Review {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  createdAt: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  role: 'admin' | 'user';
  displayName?: string;
}
