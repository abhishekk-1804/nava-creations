export interface PincodeLookupResult {
  pincode: string;
  city: string;
  stateCode: string;
  stateName: string;
  leadTimeDays: number;
  source: 'local' | 'postal_api' | 'prefix';
}

const EXACT_PIN_MAP: Record<string, { city: string; stateCode: string; stateName: string; leadTimeDays?: number }> = {
  '560001': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560002': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560003': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560004': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560008': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560011': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560034': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560038': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560041': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560066': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560076': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560100': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '560102': { city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  '570001': { city: 'Mysuru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 3 },
  '400001': { city: 'Mumbai', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 3 },
  '400050': { city: 'Mumbai', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 3 },
  '411001': { city: 'Pune', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 3 },
  '110001': { city: 'New Delhi', stateCode: '07', stateName: 'Delhi NCR', leadTimeDays: 4 },
  '122001': { city: 'Gurugram', stateCode: '06', stateName: 'Haryana', leadTimeDays: 4 },
  '201301': { city: 'Noida', stateCode: '09', stateName: 'Uttar Pradesh', leadTimeDays: 4 },
  '600001': { city: 'Chennai', stateCode: '33', stateName: 'Tamil Nadu', leadTimeDays: 3 },
  '500001': { city: 'Hyderabad', stateCode: '36', stateName: 'Telangana', leadTimeDays: 3 },
  '500081': { city: 'Hyderabad', stateCode: '36', stateName: 'Telangana', leadTimeDays: 3 },
  '700001': { city: 'Kolkata', stateCode: '19', stateName: 'West Bengal', leadTimeDays: 5 },
  '380001': { city: 'Ahmedabad', stateCode: '24', stateName: 'Gujarat', leadTimeDays: 4 },
  '302001': { city: 'Jaipur', stateCode: '08', stateName: 'Rajasthan', leadTimeDays: 4 },
  '682001': { city: 'Kochi', stateCode: '32', stateName: 'Kerala', leadTimeDays: 4 },
  '530001': { city: 'Visakhapatnam', stateCode: '37', stateName: 'Andhra Pradesh', leadTimeDays: 4 },
  '462001': { city: 'Bhopal', stateCode: '23', stateName: 'Madhya Pradesh', leadTimeDays: 5 },
  '160001': { city: 'Chandigarh', stateCode: '03', stateName: 'Punjab', leadTimeDays: 5 },
  '751001': { city: 'Bhubaneswar', stateCode: '21', stateName: 'Odisha', leadTimeDays: 5 },
  '800001': { city: 'Patna', stateCode: '10', stateName: 'Bihar', leadTimeDays: 6 },
  '403001': { city: 'Panaji', stateCode: '30', stateName: 'Goa', leadTimeDays: 4 },
  '781001': { city: 'Guwahati', stateCode: '18', stateName: 'Assam', leadTimeDays: 6 },
};

const PREFIX_MAP: Array<{ prefix: string; city: string; stateCode: string; stateName: string; leadTimeDays: number }> = [
  { prefix: '560', city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 2 },
  { prefix: '56', city: 'Bengaluru Urban', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 3 },
  { prefix: '57', city: 'Mysuru', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 3 },
  { prefix: '58', city: 'Hubballi', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 4 },
  { prefix: '59', city: 'Belagavi', stateCode: '29', stateName: 'Karnataka', leadTimeDays: 4 },
  { prefix: '400', city: 'Mumbai', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 3 },
  { prefix: '411', city: 'Pune', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 3 },
  { prefix: '403', city: 'Panaji', stateCode: '30', stateName: 'Goa', leadTimeDays: 4 },
  { prefix: '40', city: 'Mumbai', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 4 },
  { prefix: '41', city: 'Pune', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 4 },
  { prefix: '42', city: 'Nashik', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 4 },
  { prefix: '43', city: 'Chhatrapati Sambhajinagar', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 5 },
  { prefix: '44', city: 'Nagpur', stateCode: '27', stateName: 'Maharashtra', leadTimeDays: 5 },
  { prefix: '11', city: 'New Delhi', stateCode: '07', stateName: 'Delhi NCR', leadTimeDays: 4 },
  { prefix: '12', city: 'Gurugram', stateCode: '06', stateName: 'Haryana', leadTimeDays: 4 },
  { prefix: '13', city: 'Chandigarh', stateCode: '06', stateName: 'Haryana', leadTimeDays: 5 },
  { prefix: '14', city: 'Ludhiana', stateCode: '03', stateName: 'Punjab', leadTimeDays: 5 },
  { prefix: '15', city: 'Amritsar', stateCode: '03', stateName: 'Punjab', leadTimeDays: 5 },
  { prefix: '16', city: 'Chandigarh', stateCode: '03', stateName: 'Punjab', leadTimeDays: 5 },
  { prefix: '20', city: 'Noida', stateCode: '09', stateName: 'Uttar Pradesh', leadTimeDays: 4 },
  { prefix: '22', city: 'Lucknow', stateCode: '09', stateName: 'Uttar Pradesh', leadTimeDays: 5 },
  { prefix: '30', city: 'Jaipur', stateCode: '08', stateName: 'Rajasthan', leadTimeDays: 4 },
  { prefix: '31', city: 'Udaipur', stateCode: '08', stateName: 'Rajasthan', leadTimeDays: 5 },
  { prefix: '38', city: 'Ahmedabad', stateCode: '24', stateName: 'Gujarat', leadTimeDays: 4 },
  { prefix: '39', city: 'Surat', stateCode: '24', stateName: 'Gujarat', leadTimeDays: 4 },
  { prefix: '45', city: 'Indore', stateCode: '23', stateName: 'Madhya Pradesh', leadTimeDays: 5 },
  { prefix: '46', city: 'Bhopal', stateCode: '23', stateName: 'Madhya Pradesh', leadTimeDays: 5 },
  { prefix: '50', city: 'Hyderabad', stateCode: '36', stateName: 'Telangana', leadTimeDays: 3 },
  { prefix: '51', city: 'Tirupati', stateCode: '37', stateName: 'Andhra Pradesh', leadTimeDays: 4 },
  { prefix: '52', city: 'Vijayawada', stateCode: '37', stateName: 'Andhra Pradesh', leadTimeDays: 4 },
  { prefix: '53', city: 'Visakhapatnam', stateCode: '37', stateName: 'Andhra Pradesh', leadTimeDays: 4 },
  { prefix: '60', city: 'Chennai', stateCode: '33', stateName: 'Tamil Nadu', leadTimeDays: 3 },
  { prefix: '64', city: 'Coimbatore', stateCode: '33', stateName: 'Tamil Nadu', leadTimeDays: 4 },
  { prefix: '67', city: 'Kozhikode', stateCode: '32', stateName: 'Kerala', leadTimeDays: 4 },
  { prefix: '68', city: 'Kochi', stateCode: '32', stateName: 'Kerala', leadTimeDays: 4 },
  { prefix: '69', city: 'Thiruvananthapuram', stateCode: '32', stateName: 'Kerala', leadTimeDays: 4 },
  { prefix: '70', city: 'Kolkata', stateCode: '19', stateName: 'West Bengal', leadTimeDays: 5 },
  { prefix: '75', city: 'Bhubaneswar', stateCode: '21', stateName: 'Odisha', leadTimeDays: 5 },
  { prefix: '78', city: 'Guwahati', stateCode: '18', stateName: 'Assam', leadTimeDays: 6 },
  { prefix: '80', city: 'Patna', stateCode: '10', stateName: 'Bihar', leadTimeDays: 6 },
];

export const INDIAN_STATE_NAME_TO_CODE: Record<string, string> = {
  karnataka: '29',
  maharashtra: '27',
  'tamil nadu': '33',
  telangana: '36',
  kerala: '32',
  'andhra pradesh': '37',
  delhi: '07',
  'delhi ncr': '07',
  gujarat: '24',
  rajasthan: '08',
  'uttar pradesh': '09',
  'west bengal': '19',
  'madhya pradesh': '23',
  punjab: '03',
  haryana: '06',
  odisha: '21',
  bihar: '10',
  goa: '30',
  assam: '18',
};

export function lookupLocalIndianPincode(pincode: string, defaultLeadTimeDays = 4): PincodeLookupResult | null {
  const clean = pincode.trim();
  if (!/^[1-9][0-9]{5}$/.test(clean)) return null;

  const exact = EXACT_PIN_MAP[clean];
  if (exact) {
    return {
      pincode: clean,
      city: exact.city,
      stateCode: exact.stateCode,
      stateName: exact.stateName,
      leadTimeDays: exact.leadTimeDays ?? defaultLeadTimeDays,
      source: 'local',
    };
  }

  for (const entry of PREFIX_MAP) {
    if (clean.startsWith(entry.prefix)) {
      return {
        pincode: clean,
        city: entry.city,
        stateCode: entry.stateCode,
        stateName: entry.stateName,
        leadTimeDays: entry.leadTimeDays || defaultLeadTimeDays,
        source: 'prefix',
      };
    }
  }

  return null;
}
