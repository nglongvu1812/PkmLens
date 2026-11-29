export type Price = {
  amount_vnd: number | null;
  variant: string;
  condition: string;
  reason: string | null;
  source: string | null;
  source_at: string | null;
  price_stale?: boolean;
  fx_stale?: boolean;
};

export type Card = {
  id: string;
  name: string;
  number: string;
  total?: number;
  set_id: string;
  set_name: string;
  language: string;
  rarity: string;
  category?: string;
  image: string;
  source: string;
  variants: { id: string; label: string }[];
  reference_price: Price | null;
};

export type Listing = {
  id: string;
  card: Card;
  variant: string;
  variant_label: string;
  condition: string;
  asking_vnd: number | null;
  status: string;
  seller: string;
  image: string;
  is_owner: boolean;
};

export type Member = { registered: boolean; display_name: string | null; role: string };
export type SetInfo = { id: string; name: string; count: number; language: string };
export type Candidate = { card_id: string; similarity: number; card?: Card; evidence?: Record<string, unknown> };
export type SessionCard = Candidate & {
  ocrName?: string; ocrNumber?: string; source?: 'camera' | 'image' | 'video'; stillImageRepeated?: boolean;
  variant?: string | null; variantLabel?: string; variantSource?: 'user_selected';
  capture?: CaptureEvidence; centering?: CenteringMeasurement; trackKey?: string; sourceTrackKey?: string; autoAdded?: boolean; priceVnd?: number | null; priceSource?: string | null;
  priceQuote?: Price | null; priceState?: 'loading' | 'ready' | 'missing' | 'error';
};


export type CenteringMeasurement = {
  status: 'waiting_confirmation' | 'measuring' | 'uncertain_corners' | 'too_tilted' | 'borderless_or_uncertain' | 'measured';
  confidence?: number;
  unit?: 'relative_ratio';
  coordinate_space?: 'normalized_pixels';
  physical_calibration?: false;
  left_px?: number; right_px?: number; top_px?: number; bottom_px?: number;
  left_pct?: number; right_pct?: number; top_pct?: number; bottom_pct?: number;
  score_100?: number; reference_grade?: number;
  roll_deg?: number; perspective_skew_ratio?: number; inner_skew_deg?: number;
  inner_quadrilateral?: number[][];
  guides?: number[][][];
};


export type CaptureEvidence = {
  image: string; sequence: number; width: number; height: number;
  quadrilateral: number[][];
  corner_sources: string[]; corner_confidences: number[];
  sharpness: number; card_id: string; measurement_scope: 'single_frame';
  centering: CenteringMeasurement;
};

export type CameraFeedback = {
  code: 'too_dark' | 'bright_region' | 'too_small' | 'blurred' | 'corners_uncertain' | 'too_tilted' | 'steady' | 'confirmed';
  region?: number;
  regions: number[][][];
};
