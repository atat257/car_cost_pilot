# Car Cost Pilot

**Know what your car really costs. To the cent, per kilometre, for every vehicle you own.**

Fuel is only the beginning. Insurance, tax, servicing, tyres, lease instalments and depreciation quietly add up, and most drivers never see the full figure. Car Cost Pilot brings it all together, right inside Home Assistant.

- ⛽ **Record in seconds:** fill-ups, charging sessions and costs, on your phone or PC
- 📊 **See the whole picture:** cost per kilometre, month and year, with or without depreciation
- 🔍 **Check your trip computer:** compare the consumption it displays with what you really use
- 🚗 **Compare your vehicles:** petrol, diesel, gas, hybrid or electric, bought or leased, up to three side by side
- 🔁 **Enter recurring costs once:** insurance, tax and instalments are then booked by rule
- 🧾 **Keep your service record:** ready to print, plus an Excel report for every vehicle
- 👥 **Share it with your household:** decide who may record entries and who may see financial details
- 🔒 **Keep your data at home:** stored in your own Home Assistant and included in its backups

## Status

**Version 1.1.0 is here**, and it is ready for everyday use with combustion, hybrid and electric vehicles, whether bought or leased. See the [changelog](CHANGELOG.md) for what is new.

**Next on the road:**

- Automatic import of charging sessions
- Combined fuel and electricity trip computer values for (plug-in) hybrids
- Miles, gallons and mpg
- Cost forecasts for your next car, compared with the ones you already know

## Requirements

Home Assistant 2026.12.3 or newer.

## Installation

1. In Home Assistant, open **Settings → Marketplace** and add `atat257/car_cost_pilot` as a custom repository (category: Integration).
2. Install **Car Cost Pilot** and restart Home Assistant.
3. Open **Settings → Devices & services**, select **Add integration** and choose **Car Cost Pilot**.
4. Open **Car Cost Pilot** in the sidebar and add your first vehicle.

Administrators have full access. To let other users in, open **Settings → Permissions** within Car Cost Pilot.

## Update, backup and removal

- **Update:** Install new versions through the Marketplace and restart Home Assistant. If an update changes the database, a copy is created first and your data is migrated automatically.
- **Backup:** Your data is part of every Home Assistant backup that includes the configuration. You can also export it under **Settings → Export and import** within Car Cost Pilot.
- **Removal:** Removing the integration does not delete your data. If you add it again, everything is still there. To delete the data for good, remove the integration first, then delete the folder `car_cost_pilot` in your Home Assistant configuration directory.

## Data and privacy

All data is stored in a local SQLite database in your Home Assistant configuration directory. Nothing is sent to external services.

The database is stored in `<config>/car_cost_pilot/`. Removing the integration does not delete it; adding the integration again reuses the existing data. To remove all data, delete this folder after removing the integration.

## Languages

Car Cost Pilot is available in English and German and follows the language set in Home Assistant. Any other language falls back to English.

### Adding a language

1. In `custom_components/car_cost_pilot/`, copy `frontend/sprachen/en.js` to `frontend/sprachen/<code>.js` and `translations/en.json` to `translations/<code>.json`.
2. Translate the texts. Keep all keys and placeholders, such as `{km}`, unchanged.
3. Run the tests. They check that every language has the same keys and placeholders.

## Security

Please see [SECURITY.md](SECURITY.md).

## Licence

Please see [LICENSE](LICENSE).