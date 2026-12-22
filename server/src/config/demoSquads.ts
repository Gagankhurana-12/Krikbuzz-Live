import type { TeamSquad } from '../types/cricket.js';

/**
 * Fixed, documented squads used exclusively by the always-live `demo` match simulator.
 */
export const DEMO_HOME_SQUAD: TeamSquad = {
  name: 'Mumbai Mavericks',
  shortName: 'MM',
  batters: [
    'Aarav Sharma',
    'Rohan Verma',
    'Vikram Nair',
    'Siddharth Rao',
    'Karan Patel',
    'Dev Mehta',
    'Arjun Iyer',
    'Nikhil Joshi',
    'Rahul Kulkarni',
    'Pranav Desai',
    'Kabir Singh',
  ],
  bowlers: [
    'Jaspreet Gill',
    'Harsh Yadav',
    'Tushar Reddy',
    'Manish Kapoor',
    'Sameer Khan',
  ],
};

export const DEMO_AWAY_SQUAD: TeamSquad = {
  name: 'Bengaluru Strikers',
  shortName: 'BS',
  batters: [
    'Ishaan Gupta',
    'Varun Menon',
    'Aditya Shetty',
    'Kunal Bhat',
    'Mayank Tiwari',
    'Yash Agarwal',
    'Surya Pillai',
    'Deepak Chauhan',
    'Akash Das',
    'Tanmay Sen',
    'Ritesh Malhotra',
  ],
  bowlers: [
    'Bhuvan Kumar',
    'Shubham Mishra',
    'Nitin Rawat',
    'Piyush Dubey',
    'Zaid Ahmed',
  ],
};

export const DEMO_MATCH_ID = 'demo';

export function getSquadByTeamName(teamName: string): TeamSquad {
  if (teamName === DEMO_HOME_SQUAD.name) {
    return DEMO_HOME_SQUAD;
  }
  return DEMO_AWAY_SQUAD;
}
