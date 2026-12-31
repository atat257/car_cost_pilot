# Car Cost Pilot

Track real vehicle costs, compare what's next. A Home Assistant integration.

Car Cost Pilot records the actual costs of your vehicles (fuel, charging, maintenance, insurance, taxes, depreciation) down to the cent and calculates costs per kilometre and per year. The same calculation rules are meant to compare hypothetical vehicles (purchase, lease, rental) with the vehicles you already own.

Each vehicle has a service record that can be printed, an Excel report, and administrators can export and import all data.

## Status

First version, 1.0.0. Purchased vehicles with a combustion engine are fully supported, and charging sessions can be entered by hand. Automatic import of charging sessions, the back-payment for leased vehicles and the calculation of future vehicles will follow.

## Requirements

Home Assistant 2026.12.3 or newer.

## Installation

1. In Home Assistant, open Settings → Marketplace and add `atat257/car_cost_pilot` as a custom repository.
2. Install Car Cost Pilot and restart Home Assistant.
3. Add "Car Cost Pilot" under Settings → Devices & services.

Further users get their rights in the app under Settings → Permissions.

## Update, backup and removal

The data is part of the Home Assistant backup. Before an update changes the database, a copy of it is made. Removing the integration keeps the data, see below.

## Data and privacy

All data is stored in a local SQLite database inside your Home Assistant configuration directory. Nothing is sent to external services.

The database is stored in `<config>/car_cost_pilot/`. Removing the integration does not delete it; adding the integration again reuses the existing data. To remove all data, delete this folder after removing the integration.

## Adding a language

Create `custom_components/car_cost_pilot/frontend/sprachen/<code>.js` and `custom_components/car_cost_pilot/translations/<code>.json` from the English files, keep all keys and placeholders, and run the tests.

## Security

See [SECURITY.md](SECURITY.md).
