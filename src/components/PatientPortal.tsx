import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  ExternalLink,
  Map as MapIcon,
  MapPin,
  MessageSquare,
  Moon,
  Phone,
  PhoneCall,
  Search,
  Send,
  ShieldAlert,
  Sun,
  Truck,
  UserCheck,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type {
  AgencyPublicConfig,
  AmbulanceUnit,
  BleedingStatus,
  BreathingStatus,
  CallerRelation,
  ConsciousnessLevel,
  Coordinates,
  Incident,
  IncidentStatus,
  PatientTrackingView,
} from '../types/eads.ts';
import {
  formatGpsCoords,
  formatTimeClock,
  getPriorityShortLabel,
  getStatusLabel,
  getUnitTypeLabel,
} from '../utils/dispatchUtils.ts';
import { PWAInstallButton, useOnlineStatus } from '../hooks/usePWA.tsx';
import { LiveDispatchMap } from './LiveDispatchMap.tsx';
import { BrandMark } from './BrandMark.tsx';

interface PatientPortalProps {
  isDark: boolean;
  onToggleDark: () => void;
  onOpenDispatcher?: () => void;
}

interface SavedPatientProfile {
  name: string;
  phone: string;
  homeAddress: string;
  age: string;
  allergies: string;
  pastHistory: string;
  emergencyPhone: string;
}

interface QueuedSosPayload {
  queuedAt: string;
  sosMode: boolean;
  viaCall?: boolean;
  channel?: 'voice_call' | 'sms';
  dialedNumber?: string;
  callStartedAt?: string;
  callerName: string;
  callerPhone: string;
  callerRelation: CallerRelation;
  patientAge: string;
  address: string;
  landmark: string;
  coords: Coordinates | null;
  chiefComplaint: string;
  consciousness: ConsciousnessLevel;
  breathing: BreathingStatus;
  bleeding: BleedingStatus;
  clinicalNotes: string;
  allergies: string;
  pastHistory: string;
}

interface PendingCallLog {
  id: string;
  channel: 'voice_call' | 'sms';
  dialedNumber: string;
  attemptedAt: string;
  coords: Coordinates | null;
  targetIncidentId: string | null;
}

const PROFILE_KEY = 'eads_patient_profile_v1';
const OUTBOX_KEY = 'eads_patient_offline_outbox_v1';
const CALL_OUTBOX_KEY = 'eads_patient_call_outbox_v1';
const CONFIG_CACHE_KEY = 'eads_agency_public_config_v1';

const EMPTY_PROFILE: SavedPatientProfile = {
  name: '',
  phone: '',
  homeAddress: '',
  age: '',
  allergies: '',
  pastHistory: '',
  emergencyPhone: '',
};

const QUICK_SITUATIONS = [
  'Chest pain',
  'Trouble breathing',
  'Heavy bleeding',
  'Fall or broken bone',
  'Car accident',
  'Person fainted',
];

const TRACKING_STEPS: { key: IncidentStatus; label: string }[] = [
  { key: 'New', label: 'Received' },
  { key: 'Dispatched', label: 'Assigned' },
  { key: 'En Route', label: 'On the Way' },
  { key: 'On Scene', label: 'At Location' },
  { key: 'Transporting', label: 'To Hospital' },
];

const PANEL_TRANSITION = { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

function getStepIndex(status: IncidentStatus): number {
  if (status === 'New') return 0;
  if (status === 'Dispatched') return 1;
  if (status === 'En Route') return 2;
  if (status === 'On Scene') return 3;
  if (status === 'Transporting' || status === 'At Facility' || status === 'Closed') return 4;
  return -1;
}

function loadSavedProfile(): SavedPatientProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return EMPTY_PROFILE;
    return { ...EMPTY_PROFILE, ...JSON.parse(raw) };
  } catch {
    return EMPTY_PROFILE;
  }
}

function loadOutbox(): QueuedSosPayload | null {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as QueuedSosPayload) : null;
  } catch {
    return null;
  }
}

function loadCallOutbox(): PendingCallLog | null {
  try {
    const raw = localStorage.getItem(CALL_OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as PendingCallLog) : null;
  } catch {
    return null;
  }
}

function loadCachedConfig(): AgencyPublicConfig {
  try {
    const raw = localStorage.getItem(CONFIG_CACHE_KEY);
    if (!raw) return { emergencyPhone: '', emergencySms: '' };
    const parsed = JSON.parse(raw) as Partial<AgencyPublicConfig>;
    return {
      emergencyPhone: typeof parsed.emergencyPhone === 'string' ? parsed.emergencyPhone : '',
      emergencySms: typeof parsed.emergencySms === 'string' ? parsed.emergencySms : '',
    };
  } catch {
    return { emergencyPhone: '', emergencySms: '' };
  }
}

export const PatientPortal: React.FC<PatientPortalProps> = ({
  isDark,
  onToggleDark,
  onOpenDispatcher,
}) => {
  const isOnline = useOnlineStatus();

  const [mode, setMode] = useState<'request' | 'lookup'>('request');
  const [agencyConfig, setAgencyConfig] = useState<AgencyPublicConfig>(loadCachedConfig);

  // Saved Patient Profile
  const [profile, setProfile] = useState<SavedPatientProfile>(loadSavedProfile);
  const [showProfile, setShowProfile] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState(false);

  // Offline Queues (auto-send when internet returns)
  const [queuedSos, setQueuedSos] = useState<QueuedSosPayload | null>(loadOutbox);
  const [pendingCall, setPendingCall] = useState<PendingCallLog | null>(loadCallOutbox);

  // Active tracking session (token kept strictly in React memory)
  const [trackingToken, setTrackingToken] = useState<string | null>(null);
  const [trackedRequest, setTrackedRequest] = useState<PatientTrackingView | null>(null);

  // Detailed Request Form State
  const [showFullForm, setShowFullForm] = useState(false);
  const [callerName, setCallerName] = useState(profile.name);
  const [callerPhone, setCallerPhone] = useState(profile.phone);
  const [callerRelation, setCallerRelation] = useState<CallerRelation>('Patient');
  const [patientAge, setPatientAge] = useState(profile.age);
  const [address, setAddress] = useState(profile.homeAddress);
  const [landmark, setLandmark] = useState('');
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationState, setLocationState] = useState<
    'checking' | 'prompt' | 'granted' | 'denied' | 'unavailable' | 'unsupported'
  >('checking');
  const [locationDismissed, setLocationDismissed] = useState(false);

  const [chiefComplaint, setChiefComplaint] = useState('');
  const [consciousness, setConsciousness] = useState<ConsciousnessLevel>('Alert');
  const [breathing, setBreathing] = useState<BreathingStatus>('Normal');
  const [bleeding, setBleeding] = useState<BleedingStatus>('None');
  const [clinicalNotes, setClinicalNotes] = useState('');

  const [sendingSos, setSendingSos] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [callNotice, setCallNotice] = useState('');

  // Post-SOS Optional Details Form
  const [showPostDetails, setShowPostDetails] = useState(false);
  const [postName, setPostName] = useState('');
  const [postPhone, setPostPhone] = useState('');
  const [postAddress, setPostAddress] = useState('');
  const [postComplaint, setPostComplaint] = useState('');
  const [postConsciousness, setPostConsciousness] = useState<ConsciousnessLevel>('Unknown');
  const [postBreathing, setPostBreathing] = useState<BreathingStatus>('Unknown');
  const [postBleeding, setPostBleeding] = useState<BleedingStatus>('Unknown');
  const [savingPostDetails, setSavingPostDetails] = useState(false);
  const [postDetailsSaved, setPostDetailsSaved] = useState(false);

  // Lookup State
  const [lookupCallNum, setLookupCallNum] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookingUp, setLookingUp] = useState(false);

  // Tracking Actions State
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [updatingLocation, setUpdatingLocation] = useState(false);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [locationNotice, setLocationNotice] = useState('');
  const [showHomeMap, setShowHomeMap] = useState(false);

  // Load agency public emergency phone/SMS numbers
  useEffect(() => {
    fetch('/api/patient/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AgencyPublicConfig | null) => {
        if (!data) return;
        const next: AgencyPublicConfig = {
          emergencyPhone: typeof data.emergencyPhone === 'string' ? data.emergencyPhone : '',
          emergencySms: typeof data.emergencySms === 'string' ? data.emergencySms : '',
        };
        setAgencyConfig(next);
        try {
          localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
      })
      .catch(() => {
        // Offline — cached config already loaded
      });
  }, []);

  const sendRequestPayload = useCallback(async (payload: QueuedSosPayload) => {
    const res = await fetch('/api/patient/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      error?: string;
      trackingToken?: string;
      request?: PatientTrackingView;
    };
    if (!res.ok || !data.trackingToken || !data.request) {
      throw new Error(data.error || 'Server rejected request');
    }
    return { token: data.trackingToken, request: data.request };
  }, []);

  const postCallLogToIncident = useCallback(
    async (
      incidentId: string,
      token: string,
      channel: 'voice_call' | 'sms',
      dialedNumber: string,
      attemptedAt: string
    ) => {
      const res = await fetch(`/api/patient/requests/${incidentId}/call-log`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ channel, dialedNumber, attemptedAt }),
      });
      const data = (await res.json()) as { request?: PatientTrackingView; error?: string };
      if (!res.ok || !data.request) {
        throw new Error(data.error || 'Could not log call');
      }
      return data.request;
    },
    []
  );

  // Automatically flush queued offline SOS when internet returns
  useEffect(() => {
    if (!queuedSos || !isOnline || trackedRequest) return;
    let active = true;

    const tryFlush = async () => {
      try {
        const result = await sendRequestPayload(queuedSos);
        if (!active) return;
        try {
          localStorage.removeItem(OUTBOX_KEY);
        } catch {
          // Ignore
        }
        setQueuedSos(null);
        setTrackingToken(result.token);
        setTrackedRequest(result.request);
        setErrorMsg('');
      } catch {
        // Keep queued and retry
      }
    };

    tryFlush();
    const timer = window.setInterval(tryFlush, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [queuedSos, isOnline, trackedRequest, sendRequestPayload]);

  // Automatically sync pending cellular call/SMS when internet returns
  useEffect(() => {
    if (!pendingCall || !isOnline) return;
    let active = true;

    const syncCall = async () => {
      try {
        if (trackedRequest && trackingToken && pendingCall.targetIncidentId === trackedRequest.id) {
          const updated = await postCallLogToIncident(
            trackedRequest.id,
            trackingToken,
            pendingCall.channel,
            pendingCall.dialedNumber,
            pendingCall.attemptedAt
          );
          if (!active) return;
          setTrackedRequest(updated);
          setCallNotice(
            `${pendingCall.channel === 'sms' ? 'SMS' : 'Cellular call'} (${pendingCall.dialedNumber}) synced with dispatch.`
          );
        } else if (!trackedRequest && !queuedSos) {
          const payload: QueuedSosPayload = {
            queuedAt: pendingCall.attemptedAt,
            sosMode: true,
            viaCall: true,
            channel: pendingCall.channel,
            dialedNumber: pendingCall.dialedNumber,
            callStartedAt: pendingCall.attemptedAt,
            callerName: (callerName || profile.name).trim(),
            callerPhone: (callerPhone || profile.phone).trim(),
            callerRelation,
            patientAge: (patientAge || profile.age).trim(),
            address: (address || profile.homeAddress).trim(),
            landmark: landmark.trim(),
            coords: pendingCall.coords ?? coords,
            chiefComplaint:
              chiefComplaint.trim() ||
              `${pendingCall.channel === 'sms' ? 'Offline SMS' : 'Cellular Call'} Sync — Dialed ${pendingCall.dialedNumber}`,
            consciousness,
            breathing,
            bleeding,
            clinicalNotes: clinicalNotes.trim(),
            allergies: profile.allergies.trim(),
            pastHistory: profile.pastHistory.trim(),
          };
          const result = await sendRequestPayload(payload);
          if (!active) return;
          setTrackingToken(result.token);
          setTrackedRequest(result.request);
          setShowPostDetails(true);
          setCallNotice(
            `Your ${pendingCall.channel === 'sms' ? 'SMS' : 'phone call'} to ${pendingCall.dialedNumber} is now tracked live.`
          );
        }

        try {
          localStorage.removeItem(CALL_OUTBOX_KEY);
        } catch {
          // Ignore
        }
        if (active) setPendingCall(null);
      } catch {
        // Keep pending and retry when connection stabilizes
      }
    };

    syncCall();
    const timer = window.setInterval(syncCall, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    pendingCall,
    isOnline,
    trackedRequest,
    trackingToken,
    queuedSos,
    callerName,
    callerPhone,
    callerRelation,
    patientAge,
    address,
    landmark,
    coords,
    chiefComplaint,
    consciousness,
    breathing,
    bleeding,
    clinicalNotes,
    profile,
    sendRequestPayload,
    postCallLogToIncident,
  ]);

  // Real-time SSE stream for active tracked request
  useEffect(() => {
    if (!trackedRequest?.id || !trackingToken) return;
    let active = true;
    let retryTimer: number | null = null;
    let controller = new AbortController();

    const connectStream = async () => {
      controller = new AbortController();
      try {
        const res = await fetch(`/api/patient/requests/${trackedRequest.id}/stream`, {
          headers: { Authorization: `Bearer ${trackingToken}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`Stream HTTP ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const lines = frame.split('\n');
            const dataLine = lines.find((l) => l.startsWith('data: '));
            if (dataLine) {
              try {
                const nextView = JSON.parse(dataLine.slice(6)) as PatientTrackingView;
                if (active) setTrackedRequest(nextView);
              } catch {
                // Ignore malformed frame
              }
            }
          }
        }
      } catch {
        // Reconnect automatically
      }
      if (active) {
        retryTimer = window.setTimeout(connectStream, 3000);
      }
    };

    connectStream();

    return () => {
      active = false;
      controller.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [trackedRequest?.id, trackingToken]);

  // Proactively check and ask to turn on location when the Patient App opens
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationState('unsupported');
      return;
    }

    let cancelled = false;
    let permStatus: PermissionStatus | null = null;

    const triggerInitialGps = () => {
      const onPos = (pos: GeolocationPosition) => {
        if (cancelled) return;
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
        setGpsAccuracyM(
          Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null
        );
        setLocationState('granted');
      };
      navigator.geolocation.getCurrentPosition(
        onPos,
        (err) => {
          if (cancelled) return;
          if (err.code === 3) {
            navigator.geolocation.getCurrentPosition(
              onPos,
              (fallbackErr) => {
                if (cancelled) return;
                if (fallbackErr.code === 1) setLocationState('denied');
                else if (fallbackErr.code === 2) setLocationState('unavailable');
                else setLocationState('prompt');
              },
              { enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 }
            );
            return;
          }
          if (err.code === 1) {
            setLocationState('denied');
          } else if (err.code === 2) {
            setLocationState('unavailable');
          } else {
            setLocationState('prompt');
          }
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
      );
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (cancelled) return;
          permStatus = status;
          if (status.state === 'granted') {
            setLocationState('granted');
            triggerInitialGps();
          } else if (status.state === 'denied') {
            setLocationState('denied');
          } else {
            setLocationState('prompt');
            triggerInitialGps();
          }
          status.onchange = () => {
            if (cancelled) return;
            if (status.state === 'granted') {
              setLocationState('granted');
              triggerInitialGps();
            } else if (status.state === 'denied') {
              setLocationState('denied');
            } else {
              setLocationState('prompt');
            }
          };
        })
        .catch(() => {
          if (!cancelled) {
            setLocationState('prompt');
            triggerInitialGps();
          }
        });
    } else {
      setLocationState('prompt');
      triggerInitialGps();
    }

    return () => {
      cancelled = true;
      if (permStatus) permStatus.onchange = null;
    };
  }, []);

  const getQuickGps = useCallback(
    (timeoutMs = 5000): Promise<{ coords: Coordinates | null; acc: number | null; code?: number }> => {
      return new Promise((resolve) => {
        if (!navigator.geolocation) {
          resolve({ coords: null, acc: null });
          return;
        }
        const onPos = (pos: GeolocationPosition) => {
          resolve({
            coords: {
              lat: Number(pos.coords.latitude.toFixed(5)),
              lng: Number(pos.coords.longitude.toFixed(5)),
            },
            acc: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
          });
        };
        navigator.geolocation.getCurrentPosition(
          onPos,
          (err) => {
            if (err.code === 3) {
              navigator.geolocation.getCurrentPosition(
                onPos,
                (fallbackErr) => resolve({ coords: null, acc: null, code: fallbackErr.code }),
                { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 120000 }
              );
              return;
            }
            resolve({ coords: null, acc: null, code: err.code });
          },
          { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
        );
      });
    },
    []
  );

  const requestGps = useCallback(
    async (onSuccess: (nextCoords: Coordinates, accuracyM: number | null) => void) => {
      if (!navigator.geolocation) {
        setLocationState('unsupported');
        setErrorMsg('Your device cannot detect GPS automatically. Please type your address below.');
        return;
      }
      setErrorMsg('');
      setLocating(true);
      const { coords: next, acc, code } = await getQuickGps(8000);
      setLocating(false);
      if (next) {
        setLocationState('granted');
        onSuccess(next, acc);
      } else if (code === 1) {
        setLocationState('denied');
        setLocationDismissed(false);
      } else if (code === 2) {
        setLocationState('unavailable');
        setLocationDismissed(false);
      } else {
        setErrorMsg(
          'Could not get GPS right now. Please allow location access or type your street address.'
        );
      }
    },
    [getQuickGps]
  );

  const handleTurnOnLocation = () => {
    setLocationDismissed(false);
    requestGps((next, acc) => {
      setCoords(next);
      setGpsAccuracyM(acc);
    });
  };

  const saveOutboxAndNotify = (payload: QueuedSosPayload) => {
    try {
      localStorage.setItem(OUTBOX_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage error
    }
    setQueuedSos(payload);
  };

  // Record cellular voice call or SMS so it is tracked both offline and once back online
  const handleCellularContactClick = (channel: 'voice_call' | 'sms', dialedNumber: string) => {
    const attemptedAt = new Date().toISOString();
    const record: PendingCallLog = {
      id: `call-${Date.now()}`,
      channel,
      dialedNumber: dialedNumber || 'Emergency (911)',
      attemptedAt,
      coords: trackedRequest?.coords ?? queuedSos?.coords ?? coords,
      targetIncidentId: trackedRequest?.id ?? null,
    };

    try {
      localStorage.setItem(CALL_OUTBOX_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage error
    }
    setPendingCall(record);
    setCallNotice('');

    // Non-blocking background GPS check so offline call record captures fresh coordinates if GPS works without Wi-Fi
    getQuickGps(3500).then((gps) => {
      if (!gps.coords) return;
      setCoords(gps.coords);
      setGpsAccuracyM(gps.acc);
      setPendingCall((prev) => {
        if (!prev || prev.id !== record.id) return prev;
        const updated = { ...prev, coords: gps.coords };
        try {
          localStorage.setItem(CALL_OUTBOX_KEY, JSON.stringify(updated));
        } catch {
          // Ignore
        }
        return updated;
      });
    });
  };

  const clearPendingCall = () => {
    try {
      localStorage.removeItem(CALL_OUTBOX_KEY);
    } catch {
      // Ignore
    }
    setPendingCall(null);
  };

  // ONE-TAP SOS HANDLER (Zero typing required!)
  const handleOneTapSos = async () => {
    setErrorMsg('');
    setSendingSos(true);

    const gpsResult = await getQuickGps(4000);
    const resolvedCoords = gpsResult.coords ?? coords;
    if (gpsResult.coords) {
      setCoords(gpsResult.coords);
      setGpsAccuracyM(gpsResult.acc);
    }

    const payload: QueuedSosPayload = {
      queuedAt: new Date().toISOString(),
      sosMode: true,
      callerName: (callerName || profile.name).trim(),
      callerPhone: (callerPhone || profile.phone).trim(),
      callerRelation,
      patientAge: (patientAge || profile.age).trim(),
      address: (address || profile.homeAddress).trim(),
      landmark: landmark.trim(),
      coords: resolvedCoords,
      chiefComplaint: chiefComplaint.trim() || '1-Tap SOS Emergency — Immediate Help Needed',
      consciousness,
      breathing,
      bleeding,
      clinicalNotes: clinicalNotes.trim(),
      allergies: profile.allergies.trim(),
      pastHistory: profile.pastHistory.trim(),
    };

    if (!navigator.onLine) {
      saveOutboxAndNotify(payload);
      setSendingSos(false);
      return;
    }

    try {
      const result = await sendRequestPayload(payload);
      setTrackingToken(result.token);
      setTrackedRequest(result.request);
      setShowPostDetails(true);
    } catch {
      saveOutboxAndNotify(payload);
    } finally {
      setSendingSos(false);
    }
  };

  const handleSubmitDetailed = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!callerName.trim() || !callerPhone.trim()) {
      setErrorMsg('Please enter your name and phone number.');
      return;
    }
    if (!address.trim() && !coords) {
      setErrorMsg('Please enter your street address or tap "Pinpoint My GPS".');
      return;
    }
    if (!chiefComplaint.trim()) {
      setErrorMsg('Please describe what happened.');
      return;
    }

    const payload: QueuedSosPayload = {
      queuedAt: new Date().toISOString(),
      sosMode: false,
      callerName: callerName.trim(),
      callerPhone: callerPhone.trim(),
      callerRelation,
      patientAge: patientAge.trim(),
      address: address.trim(),
      landmark: landmark.trim(),
      coords,
      chiefComplaint: chiefComplaint.trim(),
      consciousness,
      breathing,
      bleeding,
      clinicalNotes: clinicalNotes.trim(),
      allergies: profile.allergies.trim(),
      pastHistory: profile.pastHistory.trim(),
    };

    if (!navigator.onLine) {
      saveOutboxAndNotify(payload);
      return;
    }

    setSubmitting(true);
    try {
      const result = await sendRequestPayload(payload);
      setTrackingToken(result.token);
      setTrackedRequest(result.request);
    } catch {
      saveOutboxAndNotify(payload);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore storage error
    }
    if (profile.name && !callerName) setCallerName(profile.name);
    if (profile.phone && !callerPhone) setCallerPhone(profile.phone);
    if (profile.homeAddress && !address) setAddress(profile.homeAddress);
    if (profile.age && !patientAge) setPatientAge(profile.age);
    setProfileSavedMsg(true);
    window.setTimeout(() => setProfileSavedMsg(false), 2500);
  };

  const handleSavePostDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackedRequest || !trackingToken) return;
    setSavingPostDetails(true);
    try {
      const res = await fetch(`/api/patient/requests/${trackedRequest.id}/details`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${trackingToken}`,
        },
        body: JSON.stringify({
          callerName: postName.trim(),
          callerPhone: postPhone.trim(),
          address: postAddress.trim(),
          chiefComplaint: postComplaint.trim(),
          consciousness: postConsciousness,
          breathing: postBreathing,
          bleeding: postBleeding,
        }),
      });
      const data = (await res.json()) as { request?: PatientTrackingView; error?: string };
      if (res.ok && data.request) {
        setTrackedRequest(data.request);
        setPostDetailsSaved(true);
        window.setTimeout(() => setPostDetailsSaved(false), 2500);
      } else {
        setErrorMsg(data.error || 'Could not update details.');
      }
    } catch {
      setErrorMsg('Could not send update right now.');
    } finally {
      setSavingPostDetails(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!lookupCallNum.trim() || !lookupPhone.trim()) {
      setErrorMsg('Please enter both your call number and phone number.');
      return;
    }
    setLookingUp(true);
    try {
      const res = await fetch('/api/patient/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseNumber: lookupCallNum.trim(),
          phone: lookupPhone.trim(),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        trackingToken?: string;
        request?: PatientTrackingView;
      };
      if (!res.ok || !data.trackingToken || !data.request) {
        setErrorMsg(data.error || 'No matching ambulance request found.');
        return;
      }
      setTrackingToken(data.trackingToken);
      setTrackedRequest(data.request);
      clearPendingCall();
    } catch {
      setErrorMsg('No connection to server right now.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleRefreshLiveLocation = () => {
    if (!trackedRequest || !trackingToken) return;
    setUpdatingLocation(true);
    setLocationNotice('');
    requestGps(async (nextCoords) => {
      try {
        const res = await fetch(`/api/patient/requests/${trackedRequest.id}/location`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${trackingToken}`,
          },
          body: JSON.stringify({ coords: nextCoords }),
        });
        const data = (await res.json()) as { request?: PatientTrackingView; error?: string };
        if (res.ok && data.request) {
          setTrackedRequest(data.request);
          setLocationNotice('Your exact GPS location was updated for the ambulance crew.');
        } else {
          setErrorMsg(data.error || 'Could not update location.');
        }
      } catch {
        setErrorMsg('Could not send location update.');
      } finally {
        setUpdatingLocation(false);
      }
    });
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackedRequest || !trackingToken || !messageText.trim()) return;
    setSendingMessage(true);
    try {
      const res = await fetch(`/api/patient/requests/${trackedRequest.id}/message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${trackingToken}`,
        },
        body: JSON.stringify({ text: messageText.trim() }),
      });
      const data = (await res.json()) as { request?: PatientTrackingView; error?: string };
      if (res.ok && data.request) {
        setTrackedRequest(data.request);
        setMessageText('');
      } else {
        setErrorMsg(data.error || 'Could not send message.');
      }
    } catch {
      setErrorMsg('Could not send message.');
    } finally {
      setSendingMessage(false);
    }
  };

  const handleCancelRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackedRequest || !trackingToken) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/patient/requests/${trackedRequest.id}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${trackingToken}`,
        },
        body: JSON.stringify({ reason: cancelReason.trim() || 'Cancelled by caller' }),
      });
      const data = (await res.json()) as { request?: PatientTrackingView; error?: string };
      if (res.ok && data.request) {
        setTrackedRequest(data.request);
        setShowCancelForm(false);
      } else {
        setErrorMsg(data.error || 'Could not cancel request.');
      }
    } catch {
      setErrorMsg('Could not cancel request.');
    } finally {
      setCancelling(false);
    }
  };

  const clearQueuedSos = () => {
    try {
      localStorage.removeItem(OUTBOX_KEY);
    } catch {
      // Ignore
    }
    setQueuedSos(null);
  };

  // Build cellular fallback tel: and sms: links using real numbers & live GPS
  const activeCallNumber =
    agencyConfig.emergencyPhone.trim() || profile.emergencyPhone.trim() || '';
  const activeSmsNumber =
    agencyConfig.emergencySms.trim() ||
    agencyConfig.emergencyPhone.trim() ||
    profile.emergencyPhone.trim() ||
    '';
  const fallbackCoords = trackedRequest?.coords ?? queuedSos?.coords ?? pendingCall?.coords ?? coords;
  const smsBody = [
    'EMERGENCY AMBULANCE NEEDED.',
    (callerName || profile.name) ? `Name: ${callerName || profile.name}.` : '',
    (address || profile.homeAddress) ? `Address: ${address || profile.homeAddress}.` : '',
    fallbackCoords
      ? `GPS: ${fallbackCoords.lat},${fallbackCoords.lng} https://maps.google.com/?q=${fallbackCoords.lat},${fallbackCoords.lng}`
      : 'GPS unavailable — please call back.',
    profile.allergies ? `Allergies: ${profile.allergies}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const smsHref = `sms:${activeSmsNumber}?body=${encodeURIComponent(smsBody)}`;
  const telHref = activeCallNumber ? `tel:${activeCallNumber}` : 'tel:911';

  const activeScreenKey =
    queuedSos && !trackedRequest
      ? 'queued'
      : trackedRequest
      ? 'tracking'
      : mode === 'lookup'
      ? 'lookup'
      : pendingCall
      ? 'pending-call'
      : 'home';

  const trackedMapIncidents = useMemo<Incident[]>(() => {
    if (!trackedRequest?.coords) return [];
    return [
      {
        id: trackedRequest.id,
        caseNumber: trackedRequest.caseNumber,
        source: 'patient',
        sosUrgent: trackedRequest.sosUrgent,
        callSynced: trackedRequest.callSynced,
        createdAt: trackedRequest.createdAt,
        updatedAt: trackedRequest.updatedAt,
        status: trackedRequest.status,
        chiefComplaint: trackedRequest.chiefComplaint,
        caller: {
          name: trackedRequest.callerName,
          phone: trackedRequest.callerPhone,
          relationship: 'Patient',
        },
        location: {
          address: trackedRequest.address,
          landmark: trackedRequest.landmark,
          sector: '',
          coords: trackedRequest.coords,
        },
        triage: {
          protocolId: '',
          priority: trackedRequest.priority,
          consciousness: 'Unknown',
          breathing: 'Unknown',
          bleeding: 'Unknown',
          patientAge: '',
          clinicalNotes: '',
          protocolVerified: false,
          vitals: { bp: '', hr: '', rr: '', spo2: '', painScore: '' },
          sample: { allergies: '', medications: '', pastHistory: '' },
          hazards: {
            hazmat: false,
            combative: false,
            trafficObstruction: false,
            infectionControl: false,
          },
          preArrivalDone: [],
        },
        assignedUnitId: trackedRequest.assignedUnit ? 'tracked-unit' : null,
        backupUnitId: null,
        destinationFacilityId: null,
        preArrivalAlert: null,
        mdtMessages: [],
        escalated: false,
        auditTrail: [],
      },
    ];
  }, [trackedRequest]);

  const trackedMapUnits = useMemo<AmbulanceUnit[]>(() => {
    if (!trackedRequest?.assignedUnit?.coords) return [];
    return [
      {
        id: 'tracked-unit',
        callsign: trackedRequest.assignedUnit.callsign,
        type: trackedRequest.assignedUnit.type,
        status: trackedRequest.assignedUnit.status,
        homeStation: '',
        sector: '',
        coords: trackedRequest.assignedUnit.coords,
        speedKmh: 0,
        headingDeg: 0,
        lastGpsPing: trackedRequest.updatedAt,
        equipmentReady: true,
        equipment: {
          defibReady: true,
          ventilatorReady: false,
          narcoticsSeal: false,
          oxygenPct: 100,
          fuelPct: 100,
          lastChecked: trackedRequest.updatedAt,
        },
        crew: {
          leadParamedic: trackedRequest.assignedUnit.leadParamedic,
          leadCert: 'Paramedic',
          driverEmt: '',
          driverCert: 'Driver',
          shiftWindow: '',
          hoursOnShift: 0,
        },
        activeIncidentId: trackedRequest.id,
      },
    ];
  }, [trackedRequest]);

  return (
    <div className="app-canvas flex min-h-screen flex-col text-slate-900 dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl dark:border-white/[0.06] dark:bg-slate-950/75">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <BrandMark compact />
            <span className="hidden items-center gap-1.5 rounded-full border border-brand-200/80 bg-brand-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-brand-700 dark:border-brand-500/20 dark:bg-brand-400/10 dark:text-brand-300 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              24/7 emergency help
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <PWAInstallButton />

            {!trackedRequest && !queuedSos && (
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setMode(mode === 'request' ? 'lookup' : 'request');
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-brand-500/40 dark:hover:text-brand-300 cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" />
                {mode === 'request' ? 'Track call' : 'Back to SOS'}
              </motion.button>
            )}

            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Toggle theme"
              className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200/80 bg-white text-slate-500 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:text-brand-300 cursor-pointer"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-5 sm:px-5 sm:py-6">
        {/* Proactive Ask-to-Turn-On-Location Banner */}
        <AnimatePresence initial={false}>
          {!locationDismissed &&
            (locationState === 'prompt' ||
              locationState === 'denied' ||
              locationState === 'unavailable') && (
              <motion.div
                key="location-ask-banner"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={PANEL_TRANSITION}
                className={`p-4 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  locationState === 'denied' || locationState === 'unavailable'
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                    : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900 text-blue-950 dark:text-blue-100'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <MapPin
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      locationState === 'denied' || locationState === 'unavailable'
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-blue-700 dark:text-blue-400'
                    }`}
                  />
                  <div>
                    <div className="font-semibold">
                      {locationState === 'denied' || locationState === 'unavailable'
                        ? 'Please turn on Location in your phone or browser settings'
                        : 'Turn on your location so ambulances can find you fast'}
                    </div>
                    <p className="mt-0.5 leading-relaxed opacity-90">
                      {locationState === 'denied' || locationState === 'unavailable'
                        ? 'Location is currently turned off or blocked. Enable Location Services (or click the location icon in your browser bar), then tap Try Again.'
                        : 'Allow GPS access now so 1-Tap SOS and offline calls already have your exact spot ready.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    disabled={locating}
                    onClick={handleTurnOnLocation}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-md cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                      locationState === 'denied' || locationState === 'unavailable'
                        ? 'bg-red-700 hover:bg-red-800'
                        : 'bg-blue-700 hover:bg-blue-800'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                      {locating
                        ? 'Turning On...'
                        : locationState === 'denied' || locationState === 'unavailable'
                        ? 'Try Again'
                        : 'Turn On Location'}
                    </motion.button>
                    {(locationState === 'denied' || locationState === 'unavailable') && (
                      <a
                        href={typeof window !== 'undefined' ? window.location.href : '/patient'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 text-[12px] font-medium underline opacity-90 hover:opacity-100 whitespace-nowrap"
                      >
                        Open Full Tab
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setLocationDismissed(true)}
                      className="px-2 py-1.5 text-[12px] opacity-75 hover:opacity-100 cursor-pointer"
                    >
                      Not now
                    </button>
                </div>
              </motion.div>
            )}
        </AnimatePresence>

        {/* Offline Warning Banner */}
        <AnimatePresence initial={false}>
          {!isOnline && (
            <motion.div
              key="offline-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={PANEL_TRANSITION}
              className="p-3.5 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-lg flex items-start gap-2.5"
            >
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div>
                <div className="font-semibold">No Wi-Fi or internet right now</div>
                <p className="mt-0.5 leading-relaxed">
                  You can still tap <strong>Call</strong> or <strong>Text GPS (SMS)</strong> using normal phone signal. We log your call &amp; GPS on your phone and track it automatically as soon as data returns.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {errorMsg && (
            <motion.div
              key="error-banner"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={PANEL_TRANSITION}
              className="p-3.5 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {activeScreenKey === 'queued' && queuedSos ? (
            /* QUEUED OFFLINE SOS SCREEN */
            <motion.div
              key="queued-screen"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={PANEL_TRANSITION}
              className="border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 rounded-lg p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                    <WifiOff className="w-4 h-4" />
                    <span>SOS Saved — Waiting for Internet Signal</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Keep this page open. Your alert and GPS pin will send automatically once connected, or call right now below—your call will be tracked too.
                  </p>
                </div>
                <span className="font-mono text-[12px] text-slate-500 tabular-nums shrink-0">
                  {formatTimeClock(queuedSos.queuedAt)}
                </span>
              </div>

              <div className="p-3 bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] rounded text-xs space-y-1">
                <div>
                  <strong>GPS Pin:</strong> {formatGpsCoords(queuedSos.coords)}
                </div>
                {queuedSos.address && (
                  <div>
                    <strong>Address:</strong> {queuedSos.address}
                  </div>
                )}
                <div>
                  <strong>Alert:</strong> {queuedSos.chiefComplaint}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <motion.a
                  whileTap={{ scale: 0.98 }}
                  href={telHref}
                  onClick={() =>
                    handleCellularContactClick('voice_call', activeCallNumber || 'Emergency (911)')
                  }
                  className="inline-flex items-center justify-center gap-2 py-3 px-4 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md"
                >
                  <PhoneCall className="w-4 h-4" />
                  Call {activeCallNumber || 'Emergency (911)'}
                </motion.a>
                <motion.a
                  whileTap={{ scale: 0.98 }}
                  href={smsHref}
                  onClick={() =>
                    handleCellularContactClick('sms', activeSmsNumber || 'Emergency SMS')
                  }
                  className="inline-flex items-center justify-center gap-2 py-3 px-4 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100/80 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/10 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <MessageSquare className="w-4 h-4" />
                  Send GPS via Text (SMS)
                </motion.a>
              </div>

              <button
                type="button"
                onClick={clearQueuedSos}
                className="text-xs text-slate-500 hover:text-red-600 underline cursor-pointer"
              >
                Cancel queued SOS
              </button>
            </motion.div>
          ) : activeScreenKey === 'pending-call' && pendingCall ? (
            /* OFFLINE CELLULAR CALL LOGGED & READY TO TRACK */
            <motion.div
              key="pending-call-screen"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={PANEL_TRANSITION}
              className="border border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 rounded-lg p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                    <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {pendingCall.channel === 'sms'
                        ? 'Emergency SMS Recorded'
                        : 'Phone Call Logged & Ready to Track'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {isOnline
                      ? 'Syncing your call and GPS pin with dispatch now...'
                      : 'We recorded your call and GPS pin offline. It will sync for live ambulance tracking as soon as internet returns.'}
                  </p>
                </div>
                <span className="font-mono text-[12px] text-slate-500 tabular-nums shrink-0">
                  {formatTimeClock(pendingCall.attemptedAt)}
                </span>
              </div>

              <div className="p-3 bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] rounded text-xs space-y-1">
                <div>
                  <strong>Dialed:</strong> {pendingCall.dialedNumber}
                </div>
                <div>
                  <strong>Saved GPS Pin:</strong> {formatGpsCoords(pendingCall.coords)}
                </div>
                {(callerName || profile.name) && (
                  <div>
                    <strong>Caller:</strong> {callerName || profile.name}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  onClick={() => {
                    if (profile.phone && !lookupPhone) setLookupPhone(profile.phone);
                    setMode('lookup');
                  }}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  Enter Call # Given on Phone
                </motion.button>
                <motion.a
                  whileTap={{ scale: 0.98 }}
                  href={telHref}
                  onClick={() =>
                    handleCellularContactClick('voice_call', activeCallNumber || 'Emergency (911)')
                  }
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100/80 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                >
                  <PhoneCall className="w-3.5 h-3.5 text-red-700 dark:text-red-400" />
                  Call Again
                </motion.a>
              </div>

              <button
                type="button"
                onClick={clearPendingCall}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 underline cursor-pointer"
              >
                Back to SOS screen
              </button>
            </motion.div>
          ) : activeScreenKey === 'tracking' && trackedRequest ? (
            /* LIVE TRACKING SCREEN */
            <motion.div
              key="tracking-screen"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={PANEL_TRANSITION}
              className="space-y-4"
            >
              <AnimatePresence initial={false}>
                {callNotice && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    className="p-3 text-xs text-blue-900 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg flex items-center gap-2"
                  >
                    <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                    <span>{callNotice}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <span>Your Request Number</span>
                      {trackedRequest.callSynced && (
                        <span className="text-blue-700 dark:text-blue-400 font-medium">
                          · Phone Call Tracked
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {trackedRequest.caseNumber}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Current Status</div>
                    <div
                      className={`mt-0.5 text-sm font-semibold ${
                        trackedRequest.status === 'Cancelled'
                          ? 'text-slate-500 dark:text-slate-400'
                          : trackedRequest.status === 'Closed' ||
                            trackedRequest.status === 'At Facility'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : trackedRequest.status === 'New'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      {getStatusLabel(trackedRequest.status)}
                    </div>
                  </div>
                </div>

                {/* Animated 5-step progress tracker */}
                {trackedRequest.status !== 'Cancelled' && (
                  <div className="pt-1">
                    <div className="grid grid-cols-5 gap-1.5">
                      {TRACKING_STEPS.map((step, idx) => {
                        const activeIdx = getStepIndex(trackedRequest.status);
                        const completed = activeIdx >= idx;
                        const isCurrent = activeIdx === idx && trackedRequest.status !== 'Closed';
                        return (
                          <div key={step.key} className="space-y-1.5">
                            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <motion.div
                                initial={false}
                                animate={{ width: completed ? '100%' : '0%' }}
                                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                                className={`h-full rounded-full ${
                                  isCurrent
                                    ? 'bg-emerald-500 dark:bg-emerald-400'
                                    : 'bg-emerald-600 dark:bg-emerald-500'
                                }`}
                              />
                            </div>
                            <div
                              className={`text-[12px] leading-tight ${
                                completed
                                  ? 'font-medium text-slate-900 dark:text-slate-100'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {step.label}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Assigned Ambulance */}
                <motion.div
                  layout
                  transition={PANEL_TRANSITION}
                  className="p-4 bg-slate-50/70 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06] rounded-md"
                >
                  {trackedRequest.assignedUnit ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                          <motion.span
                            animate={
                              trackedRequest.status === 'En Route'
                                ? { x: [0, 3, 0] }
                                : { x: 0 }
                            }
                            transition={{
                              repeat: trackedRequest.status === 'En Route' ? Infinity : 0,
                              duration: 1.6,
                              ease: 'easeInOut',
                            }}
                          >
                            <Truck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                          </motion.span>
                          <span>Ambulance {trackedRequest.assignedUnit.callsign}</span>
                          <span className="text-slate-400 font-normal">·</span>
                          <span className="font-normal text-slate-600 dark:text-slate-400">
                            {getUnitTypeLabel(trackedRequest.assignedUnit.type)}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">
                          Medic: {trackedRequest.assignedUnit.leadParamedic}
                        </div>
                      </div>

                      {trackedRequest.assignedUnit.etaMinutes !== null && (
                        <div className="text-right">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            ~{trackedRequest.assignedUnit.etaMinutes} min away
                          </div>
                          {trackedRequest.assignedUnit.distanceKm !== null && (
                            <div className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {trackedRequest.assignedUnit.distanceKm} km distance
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : trackedRequest.status === 'Cancelled' ? (
                    <div className="text-xs text-slate-600 dark:text-slate-400">
                      This request has been cancelled.
                    </div>
                  ) : (
                    <div className="text-xs text-slate-700 dark:text-slate-300">
                      Dispatch received your alert and is assigning the nearest ambulance right now.
                    </div>
                  )}

                  {trackedRequest.destinationFacility && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-white/[0.06] text-xs text-slate-600 dark:text-slate-400">
                      Hospital:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {trackedRequest.destinationFacility.name}
                      </strong>
                    </div>
                  )}
                </motion.div>

                {/* Location & Update GPS */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                  <div className="space-y-0.5">
                    <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Pickup Location</span>
                    </div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {trackedRequest.address}
                    </div>
                    <div className="font-mono text-[12px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                      <span>
                        GPS: {formatGpsCoords(trackedRequest.coords)}
                        {trackedRequest.landmark ? ` · ${trackedRequest.landmark}` : ''}
                      </span>
                      {trackedRequest.coords && (
                        <a
                          href={`https://www.google.com/maps?q=${trackedRequest.coords.lat},${trackedRequest.coords.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-sans text-blue-700 dark:text-blue-400 hover:underline font-medium"
                        >
                          Open in Maps
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {trackedRequest.status !== 'Closed' &&
                    trackedRequest.status !== 'Cancelled' && (
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        disabled={updatingLocation || locating}
                        onClick={handleRefreshLiveLocation}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-md hover:bg-slate-50/80 dark:hover:bg-white/[0.05] cursor-pointer disabled:opacity-50"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        {updatingLocation || locating ? 'Updating GPS...' : 'Update My GPS Pin'}
                      </motion.button>
                    )}
                </div>

                {!trackedRequest.coords &&
                  trackedRequest.status !== 'Closed' &&
                  trackedRequest.status !== 'Cancelled' && (
                    <div className="p-3 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md">
                      Your GPS coordinates are not pinned yet. Tap <strong>Update My GPS Pin</strong> above so your spot and the ambulance appear on the map.
                    </div>
                  )}

                {(trackedRequest.coords || trackedRequest.assignedUnit?.coords) && (
                  <LiveDispatchMap
                    title="Live Location Map"
                    incidents={trackedMapIncidents}
                    units={trackedMapUnits}
                    facilities={[]}
                    selectedIncidentId={trackedRequest.coords ? trackedRequest.id : null}
                    deviceCoords={coords}
                    onRequestDeviceLocation={
                      trackedRequest.status !== 'Closed' && trackedRequest.status !== 'Cancelled'
                        ? handleRefreshLiveLocation
                        : undefined
                    }
                    incidentLabelFormatter={() => 'Your Location'}
                    heightClass="h-60"
                  />
                )}

                {/* Quick Call / SMS while tracking */}
                {trackedRequest.status !== 'Closed' && trackedRequest.status !== 'Cancelled' && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2">
                    <motion.a
                      whileTap={{ scale: 0.98 }}
                      href={telHref}
                      onClick={() =>
                        handleCellularContactClick(
                          'voice_call',
                          activeCallNumber || 'Emergency (911)'
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100/80 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                    >
                      <PhoneCall className="w-3.5 h-3.5 text-red-700 dark:text-red-400" />
                      Call Dispatch
                    </motion.a>
                    <motion.a
                      whileTap={{ scale: 0.98 }}
                      href={smsHref}
                      onClick={() =>
                        handleCellularContactClick('sms', activeSmsNumber || 'Emergency SMS')
                      }
                      className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100/80 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                      Text GPS (SMS)
                    </motion.a>
                  </div>
                )}

                <AnimatePresence initial={false}>
                  {locationNotice && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      className="p-2.5 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{locationNotice}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* OPTIONAL POST-SOS DETAILS */}
              {trackedRequest.status !== 'Closed' && trackedRequest.status !== 'Cancelled' && (
                <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowPostDetails((v) => !v)}
                    className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50/80 dark:hover:bg-white/[0.05]/50 cursor-pointer"
                  >
                    <span>Add details while help is on the way (optional)</span>
                    {showPostDetails ? (
                      <ChevronUp className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    )}
                  </button>

                  <AnimatePresence initial={false}>
                    {showPostDetails && (
                      <motion.form
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={PANEL_TRANSITION}
                        onSubmit={handleSavePostDetails}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              value={postName}
                              onChange={(e) => setPostName(e.target.value)}
                              placeholder={
                                trackedRequest.callerName !== '1-Tap SOS Caller' &&
                                trackedRequest.callerName !== 'Phone Call Caller'
                                  ? trackedRequest.callerName
                                  : 'Your name'
                              }
                              className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                            <input
                              type="tel"
                              value={postPhone}
                              onChange={(e) => setPostPhone(e.target.value)}
                              placeholder={trackedRequest.callerPhone || 'Phone number'}
                              className="px-3 py-2 font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              value={postAddress}
                              onChange={(e) => setPostAddress(e.target.value)}
                              placeholder="Exact street, apartment, or floor"
                              className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                            <input
                              type="text"
                              value={postComplaint}
                              onChange={(e) => setPostComplaint(e.target.value)}
                              placeholder="What happened? (e.g., chest pain)"
                              className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <select
                              value={postConsciousness}
                              onChange={(e) =>
                                setPostConsciousness(e.target.value as ConsciousnessLevel)
                              }
                              className="px-2 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            >
                              <option value="Unknown">Awake?</option>
                              <option value="Alert">Awake</option>
                              <option value="Verbal">Drowsy</option>
                              <option value="Unresponsive">Unconscious</option>
                            </select>
                            <select
                              value={postBreathing}
                              onChange={(e) =>
                                setPostBreathing(e.target.value as BreathingStatus)
                              }
                              className="px-2 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            >
                              <option value="Unknown">Breathing?</option>
                              <option value="Normal">Normal</option>
                              <option value="Labored">Trouble</option>
                              <option value="Absent">Not breathing</option>
                            </select>
                            <select
                              value={postBleeding}
                              onChange={(e) =>
                                setPostBleeding(e.target.value as BleedingStatus)
                              }
                              className="px-2 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            >
                              <option value="Unknown">Bleeding?</option>
                              <option value="None">None</option>
                              <option value="Controlled">Mild</option>
                              <option value="Severe">Heavy</option>
                            </select>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              {postDetailsSaved && 'Sent to dispatcher!'}
                            </span>
                            <motion.button
                              whileTap={{ scale: 0.97 }}
                              type="submit"
                              disabled={savingPostDetails}
                              className="px-3.5 py-1.5 font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md cursor-pointer"
                            >
                              {savingPostDetails ? 'Saving...' : 'Send Details'}
                            </motion.button>
                          </div>
                        </div>
                      </motion.form>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Live Messages with Dispatcher */}
              <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg p-5 space-y-3">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                  <span>Messages with Dispatch</span>
                </div>

                {trackedRequest.messages.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Send quick updates here (gate code, landmark, or changes).
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    <AnimatePresence initial={false}>
                      {trackedRequest.messages.map((m) => (
                        <motion.div
                          key={m.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18 }}
                          className={`p-2.5 rounded-md text-xs border ${
                            m.direction === 'inbound'
                              ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100 ml-6'
                              : 'bg-slate-50/70 dark:bg-white/[0.03] border-slate-200/70 dark:border-white/[0.06] mr-6'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[12px] opacity-75">
                            <span>{m.sender}</span>
                            <span className="font-mono tabular-nums inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatTimeClock(m.timestamp)}
                            </span>
                          </div>
                          <div className="mt-1">{m.text}</div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}

                {trackedRequest.status !== 'Closed' && trackedRequest.status !== 'Cancelled' && (
                  <form onSubmit={handleSendMessage} className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={messageText}
                      onChange={(e) => setMessageText(e.target.value)}
                      placeholder="Write a message..."
                      className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                    />
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="submit"
                      disabled={sendingMessage || !messageText.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </motion.button>
                  </form>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                {trackedRequest.status !== 'Closed' && trackedRequest.status !== 'Cancelled' ? (
                  <button
                    type="button"
                    onClick={() => setShowCancelForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Cancel Request
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTrackedRequest(null);
                      setTrackingToken(null);
                      setShowPostDetails(false);
                      setCallNotice('');
                    }}
                    className="px-4 py-2 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md cursor-pointer"
                  >
                    New Request
                  </button>
                )}

                <span className="text-[12px] text-slate-500 dark:text-slate-400">
                  Urgency: {getPriorityShortLabel(trackedRequest.priority)}
                </span>
              </div>

              <AnimatePresence initial={false}>
                {showCancelForm && (
                  <motion.form
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={PANEL_TRANSITION}
                    onSubmit={handleCancelRequest}
                    className="overflow-hidden"
                  >
                    <div className="p-4 border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg space-y-2.5">
                      <div className="text-xs font-medium">Cancel this ambulance request?</div>
                      <input
                        type="text"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Optional reason"
                        className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowCancelForm(false)}
                          className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                        >
                          Keep Request
                        </button>
                        <button
                          type="submit"
                          disabled={cancelling}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800 cursor-pointer"
                        >
                          {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
                        </button>
                      </div>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
            </motion.div>
          ) : activeScreenKey === 'lookup' ? (
            /* LOOKUP EXISTING REQUEST */
            <motion.form
              key="lookup-screen"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={PANEL_TRANSITION}
              onSubmit={handleLookup}
              className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg p-5 space-y-4"
            >
              <div>
                <h1 className="text-base font-display font-semibold">Track Your Request</h1>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Enter the call number and phone number used for your request or phone call.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Request / Call Number
                  </label>
                  <input
                    type="text"
                    required
                    value={lookupCallNum}
                    onChange={(e) => setLookupCallNum(e.target.value)}
                    placeholder="e.g., CALL-26-1001"
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={lookupPhone}
                    onChange={(e) => setLookupPhone(e.target.value)}
                    placeholder="Phone number"
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                  />
                </div>
              </div>
              <motion.button
                whileTap={{ scale: 0.98 }}
                type="submit"
                disabled={lookingUp}
                className="w-full py-2.5 text-xs font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 cursor-pointer"
              >
                {lookingUp ? 'Checking...' : 'Check Status'}
              </motion.button>
            </motion.form>
          ) : (
            /* HOME: 1-TAP SOS + CELLULAR CALL/SMS FALLBACK + SAVED PROFILE + OPTIONAL FORM */
            <motion.div
              key="home-screen"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={PANEL_TRANSITION}
              className="space-y-4"
            >
              {/* BIG 1-TAP SOS CARD */}
              <div className="relative space-y-5 overflow-hidden rounded-3xl border border-red-200/80 bg-white p-5 shadow-float dark:border-red-900/50 dark:bg-slate-900/80 sm:p-6">
                <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-red-500/10 blur-3xl" />
                <div className="relative text-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-red-700 ring-1 ring-red-100 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/20">
                    <ShieldAlert className="h-3 w-3" />
                    Emergency request
                  </span>
                  <h1 className="mt-3 text-2xl font-display font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-[26px]">
                    Need an ambulance right now?
                  </h1>
                  <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                    No typing needed. One tap sends your GPS location
                    {profile.name ? ` and saved profile (${profile.name})` : ''} straight to dispatch.
                  </p>
                  {coords && (
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/20">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          Location ready ({formatGpsCoords(coords)}
                          {gpsAccuracyM !== null ? ` · ±${gpsAccuracyM}m` : ''})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowHomeMap((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 cursor-pointer"
                      >
                        <MapIcon className="h-3 w-3" />
                        {showHomeMap ? 'Hide map' : 'View my pin'}
                      </button>
                    </div>
                  )}
                </div>

                <AnimatePresence initial={false}>
                  {showHomeMap && coords && (
                    <motion.div
                      key="home-pin-map"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={PANEL_TRANSITION}
                      className="overflow-hidden"
                    >
                      <LiveDispatchMap
                        title="Your Location Pin"
                        incidents={[]}
                        units={[]}
                        facilities={[]}
                        pickerCoords={coords}
                        deviceCoords={coords}
                        onRequestDeviceLocation={handleTurnOnLocation}
                        heightClass="h-52"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="relative">
                  <motion.div
                    aria-hidden="true"
                    animate={{ scale: [1, 1.03, 1], opacity: [0.3, 0, 0.3] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="pointer-events-none absolute inset-0 rounded-2xl bg-red-500"
                  />
                  <motion.button
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.975 }}
                    type="button"
                    disabled={sendingSos}
                    onClick={handleOneTapSos}
                    className="relative flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-br from-red-600 via-red-700 to-rose-800 px-6 py-5 text-white shadow-xl shadow-red-950/25 ring-1 ring-inset ring-white/15 transition-all hover:from-red-500 hover:to-rose-700 disabled:opacity-70 cursor-pointer sm:py-6"
                  >
                    <span className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight sm:text-xl">
                      <ShieldAlert className="h-5 w-5 sm:h-6 sm:w-6" />
                      {sendingSos ? 'Sending GPS & alert…' : 'SEND HELP NOW'}
                    </span>
                    <span className="text-[12px] font-medium text-red-100/90">
                      {isOnline
                        ? '1-tap SOS · sends your location instantly'
                        : 'Offline · saves on phone and sends when signal returns'}
                    </span>
                  </motion.button>
                </div>

                {/* No Wi-Fi / Cellular Fallback Buttons — automatically logged & tracked */}
                <div className="relative">
                  <div className="mb-2.5 text-center text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    No internet? Call or text over the normal phone network — we still track it.
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <motion.a
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.975 }}
                      href={telHref}
                      onClick={() =>
                        handleCellularContactClick(
                          'voice_call',
                          activeCallNumber || 'Emergency (911)'
                        )
                      }
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-3 text-xs font-semibold text-slate-700 shadow-xs hover:border-red-300 hover:text-red-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:border-red-500/40 dark:hover:text-red-300"
                    >
                      <PhoneCall className="h-4 w-4 text-red-600 dark:text-red-400" />
                      Call {activeCallNumber || 'Emergency'}
                    </motion.a>
                    <motion.a
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.975 }}
                      href={smsHref}
                      onClick={() =>
                        handleCellularContactClick('sms', activeSmsNumber || 'Emergency SMS')
                      }
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-3 text-xs font-semibold text-slate-700 shadow-xs hover:border-sky-300 hover:text-sky-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:border-sky-500/40 dark:hover:text-sky-300"
                    >
                      <MessageSquare className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      Text GPS
                    </motion.a>
                  </div>
                </div>
              </div>

              {/* SAVED PROFILE */}
              <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowProfile((v) => !v)}
                  className="w-full px-5 py-3.5 flex items-center justify-between text-xs hover:bg-slate-50/80 dark:hover:bg-white/[0.05]/50 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                    <UserCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <span>
                      My Saved Info{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        {profile.name
                          ? `(${profile.name} · attached to SOS)`
                          : '(Save name, allergies & phone ahead of time)'}
                      </span>
                    </span>
                  </span>
                  {showProfile ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                <AnimatePresence initial={false}>
                  {showProfile && (
                    <motion.form
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={PANEL_TRANSITION}
                      onSubmit={handleSaveProfile}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
                        <p className="text-slate-500 dark:text-slate-400">
                          Saved only on this device so 1-Tap SOS and offline calls automatically share who you are and any allergies.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={profile.name}
                            onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                            placeholder="Your Full Name"
                            className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                          <input
                            type="tel"
                            value={profile.phone}
                            onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))}
                            placeholder="Your Phone Number"
                            className="px-3 py-2 font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={profile.homeAddress}
                            onChange={(e) =>
                              setProfile((p) => ({ ...p, homeAddress: e.target.value }))
                            }
                            placeholder="Home Address (optional)"
                            className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                          <input
                            type="text"
                            value={profile.age}
                            onChange={(e) => setProfile((p) => ({ ...p, age: e.target.value }))}
                            placeholder="Age (optional)"
                            className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={profile.allergies}
                            onChange={(e) =>
                              setProfile((p) => ({ ...p, allergies: e.target.value }))
                            }
                            placeholder="Allergies (optional)"
                            className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                          <input
                            type="text"
                            value={profile.pastHistory}
                            onChange={(e) =>
                              setProfile((p) => ({ ...p, pastHistory: e.target.value }))
                            }
                            placeholder="Medical conditions (optional)"
                            className="px-3 py-2 bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                        </div>
                        <input
                          type="tel"
                          value={profile.emergencyPhone}
                          onChange={(e) =>
                            setProfile((p) => ({ ...p, emergencyPhone: e.target.value }))
                          }
                          placeholder="Personal Emergency / Local Dispatch Phone # for Call & SMS fallback"
                          className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                        />
                        <div className="flex items-center justify-between">
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            {profileSavedMsg && 'Saved on this phone!'}
                          </span>
                          <motion.button
                            whileTap={{ scale: 0.97 }}
                            type="submit"
                            className="px-4 py-1.5 font-medium text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md cursor-pointer"
                          >
                            Save My Info
                          </motion.button>
                        </div>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>

              {/* OPTIONAL DETAILED REQUEST FORM */}
              <div className="border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-slate-900/80 shadow-card rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowFullForm((v) => !v)}
                  className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50/80 dark:hover:bg-white/[0.05]/50 cursor-pointer"
                >
                  <span>Or fill out details before sending</span>
                  {showFullForm ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                <AnimatePresence initial={false}>
                  {showFullForm && (
                    <motion.form
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={PANEL_TRANSITION}
                      onSubmit={handleSubmitDetailed}
                      className="overflow-hidden"
                    >
                      <div className="p-5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <motion.button
                              whileTap={{ scale: 0.97 }}
                              type="button"
                              disabled={locating}
                              onClick={() =>
                                requestGps((c, acc) => {
                                  setCoords(c);
                                  setGpsAccuracyM(acc);
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer disabled:opacity-60"
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                              {locating
                                ? 'Finding GPS...'
                                : coords
                                ? 'Update GPS Pin'
                                : 'Pinpoint My GPS'}
                            </motion.button>
                            {coords && (
                              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                                Pinned ({formatGpsCoords(coords)}
                                {gpsAccuracyM !== null ? ` · ±${gpsAccuracyM}m` : ''})
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              value={address}
                              onChange={(e) => setAddress(e.target.value)}
                              placeholder={`Street address / apartment${!coords ? ' *' : ''}`}
                              className="px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                            <input
                              type="text"
                              value={landmark}
                              onChange={(e) => setLandmark(e.target.value)}
                              placeholder="Landmark or gate code (optional)"
                              className="px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="flex flex-wrap gap-1.5">
                            {QUICK_SITUATIONS.map((item) => (
                              <motion.button
                                whileTap={{ scale: 0.95 }}
                                key={item}
                                type="button"
                                onClick={() => setChiefComplaint(item)}
                                className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                                  chiefComplaint === item
                                    ? 'bg-gradient-to-br from-brand-700 to-brand-600 text-white shadow-sm shadow-brand-950/20 border-slate-900 dark:border-slate-100 font-medium'
                                    : 'bg-slate-50/70 dark:bg-white/[0.03] text-slate-700 dark:text-slate-300 border-slate-200/70 dark:border-white/[0.06]'
                                }`}
                              >
                                {item}
                              </motion.button>
                            ))}
                          </div>
                          <input
                            type="text"
                            required
                            value={chiefComplaint}
                            onChange={(e) => setChiefComplaint(e.target.value)}
                            placeholder="What happened? *"
                            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                          <div className="grid grid-cols-3 gap-2">
                            <select
                              value={consciousness}
                              onChange={(e) =>
                                setConsciousness(e.target.value as ConsciousnessLevel)
                              }
                              className="px-2 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            >
                              <option value="Alert">Awake</option>
                              <option value="Verbal">Drowsy</option>
                              <option value="Unresponsive">Unconscious</option>
                              <option value="Unknown">Not sure</option>
                            </select>
                            <select
                              value={breathing}
                              onChange={(e) => setBreathing(e.target.value as BreathingStatus)}
                              className="px-2 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            >
                              <option value="Normal">Breathing OK</option>
                              <option value="Labored">Trouble breathing</option>
                              <option value="Absent">Not breathing</option>
                              <option value="Unknown">Not sure</option>
                            </select>
                            <select
                              value={bleeding}
                              onChange={(e) => setBleeding(e.target.value as BleedingStatus)}
                              className="px-2 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            >
                              <option value="None">No bleeding</option>
                              <option value="Controlled">Mild bleeding</option>
                              <option value="Severe">Heavy bleeding</option>
                              <option value="Unknown">Not sure</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            required
                            value={callerName}
                            onChange={(e) => setCallerName(e.target.value)}
                            placeholder="Your Name *"
                            className="px-3 py-2 text-xs bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                          />
                          <div className="relative">
                            <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="tel"
                              required
                              value={callerPhone}
                              onChange={(e) => setCallerPhone(e.target.value)}
                              placeholder="Phone Number *"
                              className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 rounded-md"
                            />
                          </div>
                        </div>

                        <motion.button
                          whileTap={{ scale: 0.98 }}
                          type="submit"
                          disabled={submitting}
                          className="w-full py-3 text-xs font-semibold text-white bg-gradient-to-br from-brand-700 to-brand-600 shadow-sm shadow-brand-950/20 rounded-md hover:from-brand-600 hover:to-brand-500 cursor-pointer"
                        >
                          {submitting ? 'Sending Request...' : 'Send Detailed Request'}
                        </motion.button>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {onOpenDispatcher && (
        <footer className="max-w-2xl w-full mx-auto px-4 py-4 text-center">
          <button
            type="button"
            onClick={onOpenDispatcher}
            className="text-[12px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline cursor-pointer"
          >
            Dispatch Staff Console
          </button>
        </footer>
      )}
    </div>
  );
};
