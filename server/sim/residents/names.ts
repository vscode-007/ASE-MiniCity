/** Diverse name pools for resident identity generation. */

export const FIRST_F = [
  'Amara', 'Beatriz', 'Chidi', 'Daniela', 'Elena', 'Fatima', 'Grace', 'Hana',
  'Ifeoma', 'Jasmine', 'Keiko', 'Leila', 'Maria', 'Nadia', 'Olga', 'Priya',
  'Rosa', 'Sofia', 'Tara', 'Uzo', 'Vera', 'Wendy', 'Ximena', 'Yara', 'Zara',
  'Aisha', 'Bianca', 'Carmen', 'Dalia', 'Esther', 'Farida', 'Greta', 'Helena',
  'Irina', 'Joana', 'Kira', 'Layla', 'Maya', 'Nora', 'Paula', 'Queenie',
  'Rania', 'Selma', 'Teresa', 'Uma', 'Valentina', 'Wilma', 'Yasmin', 'Zoe',
]

export const FIRST_M = [
  'Ahmed', 'Bruno', 'Carlos', 'David', 'Emeka', 'Felix', 'Gabriel', 'Hassan',
  'Ivan', 'Jamal', 'Kenji', 'Liam', 'Mateo', 'Nabil', 'Omar', 'Pedro',
  'Quentin', 'Rajesh', 'Samuel', 'Tomas', 'Umar', 'Victor', 'Wei', 'Xavier',
  'Yusuf', 'Zane', 'Andre', 'Boris', 'Chinedu', 'Diego', 'Enzo', 'Frank',
  'Giorgi', 'Hugo', 'Idris', 'Jonas', 'Kwame', 'Luca', 'Milan', 'Noah',
  'Otto', 'Pablo', 'Rafael', 'Stefan', 'Tariq', 'Ulises', 'Vladimir', 'Waleed',
]

export const FIRST_X = [
  'Alex', 'Blair', 'Casey', 'Dakota', 'Emery', 'Finley', 'Gray', 'Harper',
  'Indigo', 'Jules', 'Kai', 'Lane', 'Marlow', 'Noel', 'Oakley', 'Peyton',
  'Quinn', 'Remy', 'Sage', 'Tatum',
]

export const LAST = [
  'Abadi', 'Adeyemi', 'Almeida', 'Bakare', 'Bauer', 'Bello', 'Carmichael',
  'Chowdhury', 'Dias', 'Duarte', 'Egan', 'Falcone', 'Ferreira', 'Gallagher',
  'Hassan', 'Ibrahim', 'Ito', 'Jansen', 'Kaur', 'Kowalski', 'Lindqvist',
  'Machado', 'Mensah', 'Mori', 'Nakamura', 'Ndiaye', 'Okafor', 'Olsen',
  'Pereira', 'Petrov', 'Quintero', 'Rahman', 'Reyes', 'Rossi', 'Salazar',
  'Santos', 'Sato', 'Silva', 'Singh', 'Sokolov', 'Tanaka', 'Trevino',
  'Ugwu', 'Valdez', 'Vargas', 'Vasquez', 'Weber', 'Xu', 'Yamada', 'Zhang',
  'Zhou', 'Ahmadi', 'Berhane', 'Castellanos', 'Dragan', 'Eze', 'Farrell',
]

export const JOB_TITLES: Record<string, string[]> = {
  office: ['Analyst', 'Accountant', 'Consultant', 'Administrator', 'Coordinator', 'HR Officer', 'Marketing Executive'],
  business: ['Manager', 'Trader', 'Compliance Officer', 'Branch Supervisor', 'Relationship Manager'],
  medical: ['Nurse', 'Doctor', 'Lab Technician', 'Paramedic', 'Ward Clerk', 'Pharmacist'],
  retail: ['Sales Associate', 'Cashier', 'Store Manager', 'Stock Clerk', 'Barista'],
  construction: ['Site Operator', 'Electrician', 'Welder', 'Driver', 'Foreman', 'Crane Operator'],
  security: ['Security Officer', 'Facilities Guard', 'Safety Inspector'],
  student: ['Student'],
  leisure: ['Coach', 'Recreation Attendant', 'Event Staff'],
  transit: ['Bus Driver', 'Dispatcher', 'Logistics Clerk'],
  tech: ['Software Engineer', 'QA Tester', 'Systems Administrator', 'Data Technician'],
  education: ['Teacher', 'Teaching Assistant', 'Lecturer', 'Caretaker'],
  government: ['Public Servant', 'Records Officer', 'Inspection Officer', 'Policy Clerk'],
}

export const SKILLS_BY_EDU: Record<string, string[]> = {
  basic: ['customer service', 'manual labour', 'basic numeracy'],
  secondary: ['communication', 'organisation', 'computer basics', 'teamwork'],
  tertiary: ['analysis', 'project management', 'research', 'specialist certification'],
}
