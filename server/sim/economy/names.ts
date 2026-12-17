/**
 * Business naming — sector-flavoured name generator for the economy (§4).
 */

const PREFIX: Record<string, string[]> = {
  financial: ['Harborline', 'Meridian', 'Sterling', 'Northgate', 'Bluecrest', 'Anchor', 'Crestview', 'Union'],
  commercial: ['Marketrow', 'Brightside', 'Copper Kettle', 'Fairprice', 'Cornerstone', 'Lantern', 'Eastgate', 'Pawn & Co'],
  industrial: ['Ironworks', 'Ridgeline', 'Foundry', 'Ironside', 'Keystone', 'Millwright', 'Basalt', 'Grit'],
  healthcare: ['Vitalis', 'Mercy', 'Lifeline', 'Brightward', 'Haven', 'Pulse', 'Solace', 'Redcross'],
  education: ['Lumen', 'Scholar', 'Pioneer', 'Elmgrove', 'Summit', 'Quill', 'Northstar', 'Athenaeum'],
  entertainment: ['Velvet', 'Starlight', 'Grand', 'Playhouse', 'Neon', 'Orchid', 'Rialto', 'Cabana'],
  transport: ['Linehaul', 'Transit', 'Waypoint', 'Junction', 'Ferrymaster', 'Skylink', 'Portside', 'Compass'],
  technology: ['Nimbus', 'Circuit', 'Quantum', 'Dataforge', 'Byte', 'Helix', 'Vector', 'Kernel'],
  government: ['Civic', 'Municipal', 'Public Works', 'Records', 'Registry', 'Township', 'Bureau', 'Chamber'],
  residential: ['Maple Court', 'Willow', 'Briar', 'Rosemont', 'Elmstead', 'Foxglove', 'Juniper', 'Alder'],
}

const SUFFIX: Record<string, string[]> = {
  financial: ['Credit Union', 'Bank', 'Capital', 'Securities', 'Trust', 'Exchange'],
  commercial: ['Grocers', 'Outfitters', 'Supplies', 'Bakery', 'Hardware', 'Goods'],
  industrial: ['Works', 'Fabrication', 'Logistics', 'Materials', 'Assembly', 'Yard'],
  healthcare: ['Clinic', 'Medical Group', 'Health Centre', 'Care Home', 'Pharmacy'],
  education: ['Academy', 'Institute', 'School', 'Tutoring', 'College Prep'],
  entertainment: ['Cinema', 'Arcade', 'Club', 'Arena', 'Lounge', 'Theatre'],
  transport: ['Depot', 'Haulage', 'Courier', 'Garage', 'Freight'],
  technology: ['Systems', 'Labs', 'Software', 'Networks', 'Robotics'],
  government: ['Office', 'Hall', 'Department', 'Permit Office', 'Services'],
  residential: ['Residences', 'Apartments', 'Housing', 'Estates', 'Lofts'],
}

export function businessName(category: string, idNum: number, rng: { pick: <T>(a: T[]) => T }): string {
  const p = PREFIX[category] ?? PREFIX.commercial
  const s = SUFFIX[category] ?? SUFFIX.commercial
  const a = p[idNum % p.length]
  const b = s[(idNum * 7 + 3) % s.length]
  return `${a} ${b}`
}
