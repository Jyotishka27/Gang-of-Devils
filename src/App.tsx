import React, { useState, useEffect } from 'react';
import { db, auth, googleProvider, OperationType, handleFirestoreError } from './firebase';
import { signInWithPopup, signOut, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, query, where, onSnapshot, addDoc, updateDoc, doc, orderBy, limit, getDocs } from 'firebase/firestore';
import { useAuth, AuthProvider } from './contexts/AuthContext';
import { Booking, Sport, BookingType, BookingPart, Review, BookingStatus, PaymentStatus } from './types';
import { ADVANCE_AMOUNT, FOOTBALL_MIN_DURATION, CRICKET_MIN_DURATION, PRICING, OPERATING_HOURS } from './constants';
import { format, addMinutes, isAfter, isBefore, parse, startOfDay, addDays } from 'date-fns';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toaster, toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Calendar } from '@/components/ui/calendar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Star, Calendar as CalendarIcon, Clock, Users, Shield, LogOut, Check, X, CreditCard, StarHalf, MapPin, Phone, Mail, Info, Zap, Car, DoorOpen, Droplets, Activity, AlertTriangle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { BUFFER_TIME } from './constants';

const BookingSystem = () => {
  const { user, profile, isAdmin, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState('about');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [bookingSport, setBookingSport] = useState<Sport>('football');
  const [bookingType, setBookingType] = useState<BookingType>('full');
  const [bookingPart, setBookingPart] = useState<BookingPart>('Full');
  const [startTime, setStartTime] = useState('09:00');
  const [duration, setDuration] = useState(60);
  const [guestName, setGuestName] = useState('');
  const [guestContact, setGuestContact] = useState('');
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  useEffect(() => {
    const q = query(collection(db, 'bookings'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedBookings = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Booking));
      setBookings(fetchedBookings);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'bookings'));

    return unsubscribe;
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(10));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedReviews = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Review));
      setReviews(fetchedReviews);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'reviews'));

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (bookingSport === 'cricket' && duration < 90) {
      setDuration(90);
    }
  }, [bookingSport]);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      toast.success('Logged in successfully!');
    } catch (error) {
      console.error(error);
      toast.error('Failed to login');
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      toast.success('Logged out successfully!');
    } catch (error) {
      console.error(error);
      toast.error('Failed to logout');
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(auth, adminEmail, adminPassword);
      toast.success('Admin logged in successfully!');
      setIsAdminLoginOpen(false);
      setAdminEmail('');
      setAdminPassword('');
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || 'Failed to login as admin');
    }
  };

  const calculatePrice = (sport: Sport, type: BookingType, durationMin: number) => {
    const hourlyRate = sport === 'football' ? PRICING.football[type] : PRICING.cricket.full;
    return (hourlyRate * durationMin) / 60;
  };

  const checkAvailability = (date: string, start: string, end: string, part: BookingPart) => {
    const dayBookings = bookings.filter(b => b.date === date && b.status !== 'rejected' && b.status !== 'cancelled');
    
    // Convert times to minutes for easier comparison
    const toMin = (t: string) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };

    const startMin = toMin(start);
    const endMin = toMin(end);

    for (const b of dayBookings) {
      const bStartMin = toMin(b.startTime);
      const bEndMin = toMin(b.endTime);

      // Overlap check with buffer
      // A booking blocks [bStart - BUFFER, bEnd + BUFFER]
      const blockedStart = bStartMin - BUFFER_TIME;
      const blockedEnd = bEndMin + BUFFER_TIME;

      if ((startMin < blockedEnd && endMin > blockedStart)) {
        if (b.part === 'Full' || part === 'Full') return false;
        if (b.part === part) return false;
      }
    }
    return true;
  };

  const handleBooking = async () => {
    const dateStr = format(selectedDate, 'yyyy-MM-dd');
    const end = format(addMinutes(parse(startTime, 'HH:mm', new Date()), duration), 'HH:mm');

    if (!user && (!guestName || !guestContact)) {
      toast.error('Please provide your name and contact details');
      return;
    }

    if (!checkAvailability(dateStr, startTime, end, bookingPart)) {
      toast.error('Slot already booked or unavailable');
      return;
    }

    const totalAmount = calculatePrice(bookingSport, bookingType, duration);

    const newBooking: Omit<Booking, 'id'> = {
      userId: user?.uid || 'guest',
      userName: user?.displayName || guestName,
      userEmail: user?.email || guestContact,
      sport: bookingSport,
      type: bookingType,
      part: bookingPart,
      date: dateStr,
      startTime,
      endTime: end,
      status: 'pending',
      paymentStatus: 'pending',
      advanceAmount: ADVANCE_AMOUNT,
      totalAmount,
      createdAt: Date.now(),
    };

    try {
      await addDoc(collection(db, 'bookings'), newBooking);
      toast.success('Booking request sent! Admin will approve soon.');
      setIsBookingModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'bookings');
    }
  };

  const updateBookingStatus = async (id: string, status: BookingStatus) => {
    try {
      await updateDoc(doc(db, 'bookings', id), { status });
      toast.success(`Booking ${status}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `bookings/${id}`);
    }
  };

  const updatePaymentStatus = async (id: string, paymentStatus: PaymentStatus) => {
    try {
      await updateDoc(doc(db, 'bookings', id), { paymentStatus });
      toast.success(`Payment status updated to ${paymentStatus}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `bookings/${id}`);
    }
  };

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const submitReview = async () => {
    if (!user) return;
    try {
      await addDoc(collection(db, 'reviews'), {
        userId: user.uid,
        userName: user.displayName || 'Anonymous',
        rating: reviewRating,
        comment: reviewComment,
        createdAt: Date.now(),
      });
      setReviewComment('');
      toast.success('Review submitted!');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'reviews');
    }
  };

  if (authLoading) return <div className="flex items-center justify-center min-h-screen">Loading...</div>;

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 font-sans">
      <header className="sticky top-0 z-50 w-full border-b bg-white/80 backdrop-blur-md">
        <div className="container mx-auto px-4 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-slate-900 p-2 rounded-xl shadow-lg">
              <Zap className="w-8 h-8 text-emerald-500 fill-emerald-500" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tighter text-slate-900 leading-none">GOD'S TURF</h1>
              <p className="text-[10px] font-bold text-emerald-600 tracking-widest uppercase">Gang of Devils</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            {user ? (
              <div className="flex items-center gap-4">
                <span className="text-sm font-medium hidden sm:inline-block">Welcome, {user.displayName}</span>
                <Button variant="outline" size="sm" onClick={handleLogout} className="gap-2">
                  <LogOut className="w-4 h-4" /> Logout
                </Button>
              </div>
            ) : (
              <Button onClick={handleLogin} className="bg-emerald-600 hover:bg-emerald-700">Login with Google</Button>
            )}
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-2 lg:grid-cols-4 lg:w-[800px] mb-8">
            <TabsTrigger value="about">About Turf</TabsTrigger>
            <TabsTrigger value="book">Book Turf</TabsTrigger>
            <TabsTrigger value="my-bookings">My Bookings</TabsTrigger>
            <TabsTrigger value="admin">Admin Panel</TabsTrigger>
          </TabsList>

          <TabsContent value="about" className="space-y-16">
            <section className="relative h-[500px] rounded-3xl overflow-hidden shadow-2xl">
              <img 
                src="https://picsum.photos/seed/turf-sunset/1200/600" 
                alt="God's Turf Hero" 
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent flex flex-col justify-end p-8 md:p-16">
                <motion.div 
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6 }}
                  className="max-w-3xl"
                >
                  <Badge className="mb-4 bg-emerald-500 hover:bg-emerald-500 text-white border-none px-3 py-1">Premium Sports Arena</Badge>
                  <h2 className="text-5xl md:text-7xl font-black text-white mb-6 leading-none tracking-tighter">
                    PLAY LIKE A <span className="text-emerald-500">DEVIL</span>
                  </h2>
                  <p className="text-xl text-slate-200 mb-10 font-medium max-w-xl leading-relaxed">
                    Experience Kolkata's most elite 24/7 turf. Professional floodlights, 
                    premium grass, and a vibe that brings out your best game.
                  </p>
                  <div className="flex flex-wrap gap-4">
                    <Button 
                      size="lg" 
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-10 py-7 text-xl font-bold rounded-2xl shadow-xl shadow-emerald-900/20"
                      onClick={() => setActiveTab('book')}
                    >
                      Book Now
                    </Button>
                    <div className="flex items-center gap-4 px-6 py-4 bg-white/10 backdrop-blur-md rounded-2xl border border-white/10">
                      <div className="flex -space-x-3">
                        {[1, 2, 3].map(i => (
                          <div key={i} className="w-10 h-10 rounded-full border-2 border-slate-900 bg-slate-800 flex items-center justify-center text-xs font-bold text-white">
                            {String.fromCharCode(64 + i)}
                          </div>
                        ))}
                      </div>
                      <div className="text-sm">
                        <div className="font-bold text-white">500+ Players</div>
                        <div className="text-slate-400 text-xs">Booked this month</div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              </div>
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 space-y-12">
                <div className="space-y-6">
                  <h3 className="text-3xl font-black text-slate-900 tracking-tight">Facilities & Amenities</h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {[
                      { icon: Zap, label: 'Floodlights', desc: 'Night match ready' },
                      { icon: Car, label: 'Parking', desc: 'Secure space' },
                      { icon: DoorOpen, label: 'Changing Rooms', desc: 'Clean & private' },
                      { icon: Droplets, label: 'Water Bottle', desc: 'Stay hydrated' },
                      { icon: Activity, label: 'First Aid', desc: 'Safety first' },
                      { icon: Clock, label: '24/7 Access', desc: 'Play anytime' },
                    ].map((item, i) => (
                      <Card key={i} className="border-none shadow-sm p-6 hover:shadow-md transition-all group">
                        <item.icon className="w-10 h-10 mb-4 text-emerald-600 group-hover:scale-110 transition-transform" />
                        <div className="font-bold text-slate-900">{item.label}</div>
                        <div className="text-xs text-slate-500">{item.desc}</div>
                      </Card>
                    ))}
                  </div>
                </div>

                <div className="space-y-6">
                  <h3 className="text-3xl font-black text-slate-900 tracking-tight">User Reviews</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {reviews.map((review) => (
                      <Card key={review.id} className="border-none shadow-sm bg-white">
                        <CardHeader className="pb-2">
                          <div className="flex justify-between items-center">
                            <CardTitle className="text-sm font-bold">{review.userName}</CardTitle>
                            <div className="flex text-amber-400">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <Star key={i} className={`w-3 h-3 ${i < review.rating ? 'fill-current' : ''}`} />
                              ))}
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent>
                          <p className="text-sm text-slate-600 italic leading-relaxed">"{review.comment}"</p>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                  {user && (
                    <Card className="border-none shadow-sm bg-emerald-50">
                      <CardHeader>
                        <CardTitle className="text-lg font-bold">Share Your Experience</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="flex gap-2">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-6 h-6 cursor-pointer ${star <= reviewRating ? 'text-amber-400 fill-current' : 'text-slate-300'}`}
                              onClick={() => setReviewRating(star)}
                            />
                          ))}
                        </div>
                        <Input
                          placeholder="What did you love about the turf?"
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          className="bg-white border-none"
                        />
                        <Button onClick={submitReview} className="bg-emerald-600 hover:bg-emerald-700">Submit Review</Button>
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>

              <div className="space-y-8">
                <Card className="border-none shadow-sm bg-slate-900 text-white overflow-hidden">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-xl font-bold">
                      <AlertTriangle className="w-5 h-5 text-amber-400" /> Ground Rules
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <ul className="space-y-4">
                      {[
                        'No smoking inside the premises',
                        'No outside food allowed',
                        'No Chewing of Tobacco',
                        'Fine of ₹5000 for violations',
                        'Arrive 10 mins before your slot',
                        'Respect the booking time strictly',
                      ].map((rule, i) => (
                        <li key={i} className="flex items-start gap-3 text-slate-300 text-sm">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          {rule}
                        </li>
                      ))}
                    </ul>
                    <div className="p-4 bg-white/5 rounded-xl border border-white/10">
                      <div className="flex items-center gap-2 text-amber-400 mb-2">
                        <Info className="w-4 h-4" />
                        <span className="text-xs font-bold uppercase tracking-wider">Maintenance</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        A 10-minute buffer is maintained between consecutive slots to ensure the turf is in top condition for your game.
                      </p>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-none shadow-sm">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-xl font-bold">
                      <MapPin className="w-5 h-5 text-emerald-600" /> Visit Us
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="space-y-4">
                      <div className="p-4 bg-slate-50 rounded-xl">
                        <p className="text-sm font-bold text-slate-900 mb-1">Address</p>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          GC69+F85, Anandapur Rd, Mundapara, Kolkata, Karimpur, West Bengal 700150
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        <a href="mailto:godsturf@gmail.com" className="flex items-center gap-3 p-3 hover:bg-slate-50 rounded-xl transition-colors">
                          <Mail className="w-4 h-4 text-slate-400" />
                          <span className="text-xs font-medium">godsturf@gmail.com</span>
                        </a>
                        <a href="tel:+917003396909" className="flex items-center gap-3 p-3 hover:bg-slate-50 rounded-xl transition-colors">
                          <Phone className="w-4 h-4 text-slate-400" />
                          <span className="text-xs font-medium">+91-70033-96909</span>
                        </a>
                      </div>
                    </div>
                    <div className="rounded-2xl overflow-hidden h-64 bg-slate-100 shadow-inner">
                      <iframe 
                        src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3685.241564758957!2d88.4014!3d22.5318!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0%3A0x0!2zMjLCsDMxJzU0LjUiTiA4OMKwMjQnMDUuMCJF!5e0!3m2!1sen!2sin!4v1620000000000!5m2!1sen!2sin" 
                        width="100%" 
                        height="100%" 
                        style={{ border: 0 }} 
                        allowFullScreen 
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                      ></iframe>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </section>

            <section className="space-y-8">
              <div className="flex items-end justify-between">
                <h3 className="text-3xl font-black text-slate-900 tracking-tight">Arena Gallery</h3>
                <p className="text-sm text-slate-500 font-medium">God's Turf - Gang of Devils</p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[3, 4, 5, 6].map((i) => (
                  <div key={i} className="group relative rounded-2xl overflow-hidden shadow-sm aspect-[4/3]">
                    <img 
                      src={`https://picsum.photos/seed/turf${i}/800/600`} 
                      alt={`Gallery ${i}`} 
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/0 transition-colors" />
                  </div>
                ))}
              </div>
            </section>
          </TabsContent>

          <TabsContent value="book" className="space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <Card className="lg:col-span-1 border-none shadow-sm">
                <CardHeader>
                  <CardTitle>Select Date</CardTitle>
                  <CardDescription>When do you want to play?</CardDescription>
                </CardHeader>
                <CardContent>
                  <Calendar
                    mode="single"
                    selected={selectedDate}
                    onSelect={(date) => date && setSelectedDate(date)}
                    className="rounded-md border"
                    disabled={(date) => date < startOfDay(new Date())}
                  />
                </CardContent>
              </Card>

              <div className="lg:col-span-2 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Card className="border-none shadow-sm hover:ring-2 hover:ring-emerald-500 transition-all cursor-pointer" onClick={() => setBookingSport('football')}>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">Football</CardTitle>
                      <div className={`p-2 rounded-full ${bookingSport === 'football' ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
                        <Users className="w-4 h-4" />
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">Soccer Field</div>
                      <p className="text-xs text-muted-foreground">Half or Full ground available</p>
                    </CardContent>
                  </Card>
                  <Card className="border-none shadow-sm hover:ring-2 hover:ring-emerald-500 transition-all cursor-pointer" onClick={() => { setBookingSport('cricket'); setBookingType('full'); setBookingPart('Full'); }}>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">Cricket</CardTitle>
                      <div className={`p-2 rounded-full ${bookingSport === 'cricket' ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
                        <Clock className="w-4 h-4" />
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">Cricket Pitch</div>
                      <p className="text-xs text-muted-foreground">Only Full ground booking</p>
                    </CardContent>
                  </Card>
                </div>

                <Card className="border-none shadow-sm">
                  <CardHeader>
                    <CardTitle>Booking Details</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Start Time</Label>
                        <Select value={startTime} onValueChange={setStartTime}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select time" />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: 24 }).map((_, i) => {
                              const time = `${i.toString().padStart(2, '0')}:00`;
                              return <SelectItem key={time} value={time}>{time}</SelectItem>;
                            })}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Duration (Minutes)</Label>
                        <Select value={duration.toString()} onValueChange={(v) => setDuration(parseInt(v))}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select duration" />
                          </SelectTrigger>
                          <SelectContent>
                            {bookingSport === 'football' && <SelectItem value="60">60 Min</SelectItem>}
                            <SelectItem value="90">90 Min</SelectItem>
                            <SelectItem value="120">120 Min</SelectItem>
                            <SelectItem value="180">180 Min</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {bookingSport === 'football' && (
                      <div className="space-y-2">
                        <Label>Ground Type</Label>
                        <Select value={bookingType} onValueChange={(v: BookingType) => {
                          setBookingType(v);
                          if (v === 'full') setBookingPart('Full');
                          else setBookingPart('A');
                        }}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select type" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="half">Half Ground</SelectItem>
                            <SelectItem value="full">Full Ground</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    {bookingType === 'half' && (
                      <div className="space-y-2">
                        <Label>Select Side</Label>
                        <Select value={bookingPart} onValueChange={(v: BookingPart) => setBookingPart(v)}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select side" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="A">Side A</SelectItem>
                            <SelectItem value="B">Side B</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    {!user && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Your Name</Label>
                          <Input 
                            placeholder="John Doe" 
                            value={guestName} 
                            onChange={(e) => setGuestName(e.target.value)} 
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Contact Number / Email</Label>
                          <Input 
                            placeholder="+91 98765 43210" 
                            value={guestContact} 
                            onChange={(e) => setGuestContact(e.target.value)} 
                          />
                        </div>
                      </div>
                    )}

                    <div className="p-4 bg-emerald-50 rounded-lg border border-emerald-100">
                      <div className="flex justify-between items-center">
                        <span className="text-emerald-800 font-medium">Total Price:</span>
                        <span className="text-2xl font-bold text-emerald-900">₹{calculatePrice(bookingSport, bookingType, duration)}</span>
                      </div>
                      <p className="text-xs text-emerald-600 mt-1">₹{ADVANCE_AMOUNT} advance required after approval</p>
                    </div>
                  </CardContent>
                  <CardFooter>
                    <Button className="w-full bg-emerald-600 hover:bg-emerald-700" onClick={handleBooking}>Request Booking</Button>
                  </CardFooter>
                </Card>
              </div>
            </div>

            <div className="mt-12">
            </div>
          </TabsContent>

          <TabsContent value="my-bookings">
            <Card className="border-none shadow-sm">
              <CardHeader>
                <CardTitle>My Bookings</CardTitle>
                <CardDescription>
                  View and manage your upcoming sessions
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Sport</TableHead>
                        <TableHead>Date & Time</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Payment</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {bookings
                        .filter(b => b.userId === user?.uid || (b.userId === 'guest' && b.userEmail === guestContact))
                        .map((booking) => (
                        <TableRow key={booking.id}>
                          <TableCell>
                            <Badge variant="outline" className="capitalize">
                              {booking.sport} ({booking.type})
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="text-sm">{booking.date}</div>
                            <div className="text-xs text-muted-foreground">{booking.startTime} - {booking.endTime}</div>
                          </TableCell>
                          <TableCell>
                            <Badge className={`capitalize ${
                              booking.status === 'approved' ? 'bg-emerald-100 text-emerald-700' :
                              booking.status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                              'bg-red-100 text-red-700'
                            }`}>
                              {booking.status}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="capitalize">
                              {booking.paymentStatus.replace('_', ' ')}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              {booking.status === 'pending' && (
                                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => updateBookingStatus(booking.id, 'cancelled')}>
                                  Cancel
                                </Button>
                              )}
                              {booking.status === 'approved' && booking.paymentStatus === 'pending' && (
                                <Dialog>
                                  <DialogTrigger render={<Button size="sm" className="bg-emerald-600" />}>
                                    Pay Advance
                                  </DialogTrigger>
                                  <DialogContent>
                                    <DialogHeader>
                                      <DialogTitle>Pay Advance Amount</DialogTitle>
                                      <DialogDescription>
                                        Pay ₹{ADVANCE_AMOUNT} to confirm your booking for {booking.date}.
                                      </DialogDescription>
                                    </DialogHeader>
                                    <div className="py-4 space-y-4">
                                      <div className="flex items-center gap-4 p-4 border rounded-lg">
                                        <CreditCard className="w-8 h-8 text-emerald-600" />
                                        <div>
                                          <div className="font-medium">Secure Payment Gateway</div>
                                          <div className="text-xs text-muted-foreground">All major cards and UPI accepted</div>
                                        </div>
                                      </div>
                                    </div>
                                    <DialogFooter>
                                      <Button className="w-full bg-emerald-600" onClick={() => updatePaymentStatus(booking.id, 'advance_paid')}>
                                        Pay ₹{ADVANCE_AMOUNT} Now
                                      </Button>
                                    </DialogFooter>
                                  </DialogContent>
                                </Dialog>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="admin">
            {!isAdmin ? (
              <Card className="border-none shadow-sm bg-emerald-900 text-white">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Shield className="w-5 h-5" /> Admin Access
                  </CardTitle>
                  <CardDescription className="text-emerald-100">
                    Turf owners can login here to manage bookings and view analytics.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Dialog open={isAdminLoginOpen} onOpenChange={setIsAdminLoginOpen}>
                    <DialogTrigger render={<Button className="bg-white text-emerald-900 hover:bg-emerald-50" />}>
                      Login as Admin
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Admin Login</DialogTitle>
                        <DialogDescription>
                          Enter your specific admin credentials to manage the turf.
                        </DialogDescription>
                      </DialogHeader>
                      <form onSubmit={handleAdminLogin} className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label htmlFor="email">Admin Email</Label>
                          <Input 
                            id="email" 
                            type="email" 
                            placeholder="admin@turftime.com" 
                            value={adminEmail}
                            onChange={(e) => setAdminEmail(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="password">Password</Label>
                          <Input 
                            id="password" 
                            type="password" 
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            required
                          />
                        </div>
                        <Button type="submit" className="w-full bg-emerald-600">
                          Login
                        </Button>
                      </form>
                    </DialogContent>
                  </Dialog>
                </CardContent>
              </Card>
            ) : (
              <Card className="border-none shadow-sm">
                <CardHeader>
                  <CardTitle>Admin Dashboard</CardTitle>
                  <CardDescription>
                    Manage and approve all turf bookings
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>User</TableHead>
                          <TableHead>Sport</TableHead>
                          <TableHead>Date & Time</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Payment</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {bookings.map((booking) => (
                          <TableRow key={booking.id}>
                            <TableCell>
                              <div className="font-medium">{booking.userName}</div>
                              <div className="text-xs text-muted-foreground">{booking.userEmail}</div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="capitalize">
                                {booking.sport} ({booking.type})
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="text-sm">{booking.date}</div>
                              <div className="text-xs text-muted-foreground">{booking.startTime} - {booking.endTime}</div>
                            </TableCell>
                            <TableCell>
                              <Badge className={`capitalize ${
                                booking.status === 'approved' ? 'bg-emerald-100 text-emerald-700' :
                                booking.status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                                'bg-red-100 text-red-700'
                              }`}>
                                {booking.status}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="capitalize">
                                {booking.paymentStatus.replace('_', ' ')}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-2">
                                {booking.status === 'pending' && (
                                  <>
                                    <Button size="sm" variant="outline" className="text-emerald-600 hover:text-emerald-700" onClick={() => updateBookingStatus(booking.id, 'approved')}>
                                      <Check className="w-4 h-4" />
                                    </Button>
                                    <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700" onClick={() => updateBookingStatus(booking.id, 'rejected')}>
                                      <X className="w-4 h-4" />
                                    </Button>
                                  </>
                                )}
                                {booking.status === 'approved' && booking.paymentStatus === 'pending' && (
                                  <Button size="sm" variant="outline" onClick={() => updatePaymentStatus(booking.id, 'advance_paid')}>
                                    Mark Advance Paid
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        </Tabs>
      </main>
      <Toaster position="top-center" />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BookingSystem />
      </AuthProvider>
    </ErrorBoundary>
  );
}
