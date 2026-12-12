class DZMBridgeConfig
{
    bool enabled;
    int intervalSeconds;
};

// What the bridge remembers of a player between two writes, to tell for how long the player has stood still.
class DZMBridgeTrack
{
    float x;
    float z;
    float yaw;
    float idle;
    int seen;
};

modded class MissionServer
{
    protected static const string DZM_BRIDGE_DIRECTORY = "$profile:DZMBridge";
    protected static const string DZM_BRIDGE_CONFIG = "$profile:DZMBridge/config.json";
    protected static const string DZM_BRIDGE_LIVE = "$profile:DZMBridge/live.json";
    // Replaced by the name of the build when the mod is packed (tools/live-mod/build.mjs); the manager tells from it whether the game runs the mod it brings.
    protected static const string DZM_BRIDGE_BUILD = "@BUILD@";

    protected bool m_DZMBridgeEnabled;
    protected float m_DZMBridgeInterval;
    protected float m_DZMBridgeElapsed;
    protected int m_DZMBridgeSequence;
    // Frames the server has simulated since the last write, and the time they took: the frame rate is their quotient.
    protected int m_DZMBridgeFrames;
    protected float m_DZMBridgeFrameTime;
    protected ref array<Man> m_DZMBridgePlayers;
    protected ref map<string, ref DZMBridgeTrack> m_DZMBridgeTracks;
    // The damage zones a kind of character has, by its class: reading one it does not have is a script error that ends the write.
    protected ref map<string, ref TStringArray> m_DZMBridgeZoneNames;
    // The named places of the map (towns, villages, camps, hills, ruins, stations), read from the game's world config once: names and positions side by side.
    protected bool m_DZMBridgePlacesLoaded;
    protected ref array<string> m_DZMBridgePlaceNames;
    protected ref array<float> m_DZMBridgePlaceX;
    protected ref array<float> m_DZMBridgePlaceZ;

    override void OnInit()
    {
        super.OnInit();

        m_DZMBridgeEnabled = false;
        m_DZMBridgeInterval = 1.0;
        m_DZMBridgeElapsed = 0.0;
        m_DZMBridgeSequence = 0;
        m_DZMBridgeFrames = 0;
        m_DZMBridgeFrameTime = 0.0;

        if (!FileExist(DZM_BRIDGE_CONFIG))
            return;

        DZMBridgeConfig config;
        string errorMessage;
        if (!JsonFileLoader<DZMBridgeConfig>.LoadFile(DZM_BRIDGE_CONFIG, config, errorMessage))
            return;
        if (!config.enabled)
            return;

        int interval = config.intervalSeconds;
        if (interval < 1)
            interval = 1;
        else if (interval > 10)
            interval = 10;

        m_DZMBridgeInterval = interval;
        m_DZMBridgeEnabled = true;
        m_DZMBridgePlayers = new array<Man>;
        m_DZMBridgeTracks = new map<string, ref DZMBridgeTrack>;
        m_DZMBridgeZoneNames = new map<string, ref TStringArray>;
    }

    override void OnUpdate(float timeslice)
    {
        super.OnUpdate(timeslice);

        if (!m_DZMBridgeEnabled)
            return;

        m_DZMBridgeFrames++;
        m_DZMBridgeFrameTime += timeslice;
        m_DZMBridgeElapsed += timeslice;
        if (m_DZMBridgeElapsed < m_DZMBridgeInterval)
            return;

        m_DZMBridgeElapsed -= m_DZMBridgeInterval;
        DZMBridgeWriteLiveData();
    }

    protected void DZMBridgeWriteLiveData()
    {
        m_DZMBridgeSequence++;
        if (!m_DZMBridgePlacesLoaded)
            DZMBridgeLoadPlaces();
        string output = "{\"version\":1,\"build\":\"" + DZM_BRIDGE_BUILD + "\",\"seq\":" + m_DZMBridgeSequence + ",\"world\":" + DZMBridgeWorld() + ",\"players\":[";
        bool first = true;

        m_DZMBridgePlayers.Clear();
        GetGame().GetPlayers(m_DZMBridgePlayers);
        foreach (Man man : m_DZMBridgePlayers)
        {
            PlayerBase player = PlayerBase.Cast(man);
            if (!player)
                continue;

            PlayerIdentity identity = player.GetIdentity();
            if (!identity)
                continue;

            if (!first)
                output += ",";
            first = false;

            vector position = player.GetPosition();
            vector velocity = GetVelocity(player);
            HumanCommandVehicle command = player.GetCommand_Vehicle();
            if (command)
            {
                Transport transport = command.GetTransport();
                if (transport)
                    velocity = GetVelocity(transport);
            }

            output += "{\"id\":\"" + identity.GetPlainId() + "\",\"x\":" + DZMBridgeFormat(position[0]);
            output += ",\"z\":" + DZMBridgeFormat(position[2]);
            output += ",\"speed\":" + DZMBridgeFormat(velocity.Length() * 3.6);
            output += ",\"health\":" + DZMBridgeFormat(player.GetHealth("", "Health"));
            output += ",\"blood\":" + DZMBridgeFormat(player.GetHealth("", "Blood"));
            output += ",\"shock\":" + DZMBridgeFormat(player.GetHealth("", "Shock")) + DZMBridgeDetails(player, identity.GetPlainId()) + "}";
        }

        // Players who have gone are forgotten, so a player who comes back starts at zero.
        for (int track = m_DZMBridgeTracks.Count() - 1; track >= 0; track--)
        {
            if (m_DZMBridgeTracks.GetElement(track).seen != m_DZMBridgeSequence)
                m_DZMBridgeTracks.RemoveElement(track);
        }

        output += "]}";
        MakeDirectory(DZM_BRIDGE_DIRECTORY);
        FileHandle file = OpenFile(DZM_BRIDGE_LIVE, FileMode.WRITE);
        if (file)
        {
            FPrint(file, output);
            CloseFile(file);
        }
    }

    // The server and the world it simulates: frame rate, the game's date and time, and the weather. Weather is percent, wind is metres per second and the bearing it blows toward.
    protected string DZMBridgeWorld()
    {
        int year;
        int month;
        int day;
        int hour;
        int minute;
        GetGame().GetWorld().GetDate(year, month, day, hour, minute);

        // The game's own GetFPS() reads 0 on a dedicated server, so the frames are counted here.
        int fps = 0;
        if (m_DZMBridgeFrameTime > 0)
            fps = Math.Round(m_DZMBridgeFrames / m_DZMBridgeFrameTime);
        m_DZMBridgeFrames = 0;
        m_DZMBridgeFrameTime = 0.0;

        string text = "{\"fps\":" + fps + ",\"year\":" + year + ",\"month\":" + month + ",\"day\":" + day + ",\"hour\":" + hour + ",\"minute\":" + minute;
        text += ",\"night\":" + DZMBridgeFlag(GetGame().GetWorld().IsNight());

        Weather weather = GetGame().GetWeather();
        if (weather)
        {
            text += ",\"overcast\":" + DZMBridgeFormat(weather.GetOvercast().GetActual() * 100.0);
            text += ",\"fog\":" + DZMBridgeFormat(weather.GetFog().GetActual() * 100.0);
            text += ",\"rain\":" + DZMBridgeFormat(weather.GetRain().GetActual() * 100.0);
            text += ",\"snow\":" + DZMBridgeFormat(weather.GetSnowfall().GetActual() * 100.0);
            text += ",\"windSpeed\":" + DZMBridgeFormat(weather.GetWindSpeed());

            vector wind = weather.GetWind();
            float heading = Math.Atan2(wind[0], wind[2]) * Math.RAD2DEG;
            if (heading < 0)
                heading += 360.0;
            text += ",\"windHeading\":" + DZMBridgeFormat(heading);
        }
        return text + "}";
    }

    // The needs and condition of a player, as further fields of the player's entry, each cut to what a window of details shows.
    protected string DZMBridgeDetails(PlayerBase player, string id)
    {
        string details = "";
        details += ",\"water\":" + DZMBridgePercent(player.GetStatWater());
        details += ",\"energy\":" + DZMBridgePercent(player.GetStatEnergy());
        details += ",\"stamina\":" + DZMBridgePercent(player.GetStatStamina());
        details += ",\"toxicity\":" + DZMBridgePercent(player.GetStatToxicity());

        // Heat comfort runs from -1 (freezing) to 1 (hot): written as -100 to 100.
        PlayerStat<float> heat = player.GetStatHeatComfort();
        if (heat)
            details += ",\"heat\":" + DZMBridgeFormat(heat.Get() * 100.0);

        int bleeding = 0;
        BleedingSourcesManagerServer sources = player.GetBleedingManagerServer();
        if (sources)
            bleeding = sources.GetBleedingSourcesCount();
        details += ",\"bleeding\":" + bleeding;
        // Splinted legs are still broken until they have healed.
        details += ",\"brokenLegs\":" + DZMBridgeFlag(player.GetBrokenLegs() != eBrokenLegs.NO_BROKEN_LEGS);
        details += ",\"unconscious\":" + DZMBridgeFlag(player.IsUnconscious());

        EntityAI hands = player.GetEntityInHands();
        if (hands)
            details += ",\"hands\":\"" + hands.GetType() + "\"" + DZMBridgeHands(hands);

        details += DZMBridgeMovement(player, id);
        details += DZMBridgeEnvironment(player);
        details += ",\"zones\":" + DZMBridgeZones(player);
        details += ",\"effects\":" + DZMBridgeEffects(player);
        return details;
    }

    // The item in the hands beyond its name: its condition and, for a weapon, the ammunition and what is mounted on it.
    protected string DZMBridgeHands(EntityAI hands)
    {
        string text = "";
        float healthMax = hands.GetMaxHealth("", "");
        if (healthMax > 0)
            text += ",\"handsHealth\":" + DZMBridgeFormat(hands.GetHealth("", "") / healthMax * 100.0);

        Weapon weapon = Weapon.Cast(hands);
        if (!weapon)
            return text;

        // Rounds in every chamber and internal magazine, and in the magazine in the weapon; a fired casing is not a round.
        int ammo = 0;
        for (int muzzle = 0; muzzle < weapon.GetMuzzleCount(); muzzle++)
        {
            ammo += weapon.GetTotalCartridgeCount(muzzle);
            Magazine magazine = weapon.GetMagazine(muzzle);
            if (magazine)
                ammo += magazine.GetAmmoCount();
        }
        int current = weapon.GetCurrentMuzzle();
        bool chambered = !weapon.IsChamberEmpty(current) && !weapon.IsChamberFiredOut(current);
        text += ",\"ammo\":" + ammo + ",\"chambered\":" + DZMBridgeFlag(chambered);

        string mounted = "";
        GameInventory inventory = weapon.GetInventory();
        int count = inventory.AttachmentCount();
        if (count > 8)
            count = 8;
        for (int index = 0; index < count; index++)
        {
            EntityAI attachment = inventory.GetAttachmentFromIndex(index);
            // The magazine is told above.
            if (!attachment || Magazine.Cast(attachment))
                continue;
            if (mounted != "")
                mounted += ",";
            mounted += "\"" + attachment.GetType() + "\"";
        }
        return text + ",\"mounted\":[" + mounted + "]";
    }

    // Where the player looks and how the player moves: compass bearing (0 north, 90 east), height, stance and pace of the game's own numbering, and how long the player has stood still.
    protected string DZMBridgeMovement(PlayerBase player, string id)
    {
        vector position = player.GetPosition();
        float yaw = player.GetOrientation()[0];
        if (yaw < 0)
            yaw += 360.0;

        string text = ",\"heading\":" + DZMBridgeFormat(yaw) + ",\"altitude\":" + DZMBridgeFormat(position[1]);
        HumanMovementState state = player.m_MovementState;
        if (state)
            text += ",\"stance\":" + state.m_iStanceIdx + ",\"movement\":" + state.m_iMovement;
        text += ",\"swimming\":" + DZMBridgeFlag(player.IsSwimming()) + ",\"inVehicle\":" + DZMBridgeFlag(player.IsInVehicle());
        text += DZMBridgePlaceFields(position);
        text += ",\"idle\":" + DZMBridgeIdle(position, yaw, id);
        return text;
    }

    // Reads the places of the map from its world config: CfgWorlds <world> Names, one class each with a type and a position (x, z). Sea areas, view points and offices say little and are left out.
    protected void DZMBridgeLoadPlaces()
    {
        m_DZMBridgePlacesLoaded = true;
        m_DZMBridgePlaceNames = new array<string>;
        m_DZMBridgePlaceX = new array<float>;
        m_DZMBridgePlaceZ = new array<float>;

        string path = "CfgWorlds " + GetGame().GetWorldName() + " Names";
        int count = GetGame().ConfigGetChildrenCount(path);
        for (int index = 0; index < count; index++)
        {
            string place = "";
            if (!GetGame().ConfigGetChildName(path, index, place))
                continue;

            string kind = "";
            GetGame().ConfigGetText(path + " " + place + " type", kind);
            if (!DZMBridgeIsPlaceKind(kind))
                continue;

            TFloatArray position = new TFloatArray;
            GetGame().ConfigGetFloatArray(path + " " + place + " position", position);
            if (position.Count() < 2)
                continue;

            string label = "";
            GetGame().ConfigGetText(path + " " + place + " name", label);
            m_DZMBridgePlaceNames.Insert(DZMBridgePlaceName(place, label));
            m_DZMBridgePlaceX.Insert(position[0]);
            m_DZMBridgePlaceZ.Insert(position[1]);
            // The first few, so that a map with names the mod does not make sense of can be looked at in the log.
            if (m_DZMBridgePlaceNames.Count() <= 5)
                Print("[DZMBridge] place class " + place + ", name \"" + label + "\", kind " + kind + " -> " + m_DZMBridgePlaceNames[m_DZMBridgePlaceNames.Count() - 1]);
        }
        Print("[DZMBridge] named places found: " + m_DZMBridgePlaceNames.Count());
    }

    protected bool DZMBridgeIsPlaceKind(string kind)
    {
        return kind == "Capital" || kind == "City" || kind == "Village" || kind == "Local" || kind == "Camp" || kind == "Hill" || kind == "Ruin" || kind == "RailroadStation";
    }

    // What to call a place. The name inside its config class when that is plain text (a string table key is translated first); otherwise the class name without its prefix, "Settlement_Chernogorsk" being Chernogorsk. Chernarus keeps its names in Cyrillic and so falls back to the class; a custom map may call its classes City_9 and keep the real name inside.
    protected string DZMBridgePlaceName(string place, string label)
    {
        if (label.Length() > 1 && (label.Get(0) == "$" || label.Get(0) == "#"))
            label = Widget.TranslateString("#" + label.Substring(1, label.Length() - 1));
        if (DZMBridgeIsPlainName(label))
            return label;

        TStringArray prefixes = {"Settlement_", "Camp_", "Hill_", "Ruin_", "RailroadStation_"};
        foreach (string prefix : prefixes)
        {
            if (place.IndexOf(prefix) == 0)
            {
                place = place.Substring(prefix.Length(), place.Length() - prefix.Length());
                break;
            }
        }
        place.Replace("_", " ");
        return place;
    }

    // Printable ASCII without quote and backslash, so that it goes into the JSON as it is. A key that was not translated starts with # or $ and is no name.
    protected bool DZMBridgeIsPlainName(string name)
    {
        if (name.Length() < 1 || name.Length() > 60)
            return false;
        string first = name.Get(0);
        if (first == "#" || first == "$")
            return false;
        for (int index = 0; index < name.Length(); index++)
        {
            int code = name.Get(index).ToAscii();
            if (code < 32 || code > 126 || code == 34 || code == 92)
                return false;
        }
        return true;
    }

    // The nearest named place to a position and its distance in metres, as further fields of the player's entry; nothing when the map has none.
    protected string DZMBridgePlaceFields(vector position)
    {
        int nearest = -1;
        float best = 0;
        for (int index = 0; index < m_DZMBridgePlaceNames.Count(); index++)
        {
            float dx = position[0] - m_DZMBridgePlaceX[index];
            float dz = position[2] - m_DZMBridgePlaceZ[index];
            float squared = dx * dx + dz * dz;
            if (nearest < 0 || squared < best)
            {
                nearest = index;
                best = squared;
            }
        }
        if (nearest < 0)
            return "";

        int metres = Math.Round(Math.Sqrt(best));
        return ",\"place\":\"" + m_DZMBridgePlaceNames[nearest] + "\",\"placeDistance\":" + metres;
    }

    // Seconds since the player last moved more than a metre or turned more than a few degrees.
    protected string DZMBridgeIdle(vector position, float yaw, string id)
    {
        DZMBridgeTrack track = m_DZMBridgeTracks.Get(id);
        if (!track)
        {
            track = new DZMBridgeTrack();
            track.x = position[0];
            track.z = position[2];
            track.yaw = yaw;
            m_DZMBridgeTracks.Insert(id, track);
        }
        else
        {
            float dx = position[0] - track.x;
            float dz = position[2] - track.z;
            float turn = yaw - track.yaw;
            if (turn > 180.0)
                turn -= 360.0;
            else if (turn < -180.0)
                turn += 360.0;

            if (dx * dx + dz * dz < 1.0 && Math.AbsFloat(turn) < 3.0)
            {
                track.idle += m_DZMBridgeInterval;
            }
            else
            {
                track.idle = 0;
                track.x = position[0];
                track.z = position[2];
                track.yaw = yaw;
            }
        }
        track.seen = m_DZMBridgeSequence;
        return DZMBridgeFormat(track.idle);
    }

    // What the surroundings do to the player: wet, under a roof, and the air temperature the game works with (degrees Celsius).
    protected string DZMBridgeEnvironment(PlayerBase player)
    {
        string text = ",\"indoors\":" + DZMBridgeFlag(player.IsSoundInsideBuilding());
        PlayerStat<int> wet = player.GetStatWet();
        if (wet)
            text += ",\"wet\":" + DZMBridgeFlag(wet.Get() > 0);
        if (player.m_Environment)
            text += ",\"airTemp\":" + DZMBridgeFormat(player.m_Environment.GetTemperature());
        return text;
    }

    // The health of the body zones as percent of each one's own maximum, in the order head, torso, left arm, left hand, right arm, right hand, left leg, left foot, right leg, right foot; null for a zone this character does not have.
    protected string DZMBridgeZones(PlayerBase player)
    {
        string type = player.GetType();
        TStringArray names = m_DZMBridgeZoneNames.Get(type);
        if (!names)
        {
            names = new TStringArray;
            player.GetDamageZones(names);
            m_DZMBridgeZoneNames.Insert(type, names);
        }

        string zones = DZMBridgeZone(player, names, "Head") + "," + DZMBridgeZone(player, names, "Torso") + ",";
        zones += DZMBridgeZone(player, names, "LeftArm") + "," + DZMBridgeZone(player, names, "LeftHand") + "," + DZMBridgeZone(player, names, "RightArm") + "," + DZMBridgeZone(player, names, "RightHand") + ",";
        zones += DZMBridgeZone(player, names, "LeftLeg") + "," + DZMBridgeZone(player, names, "LeftFoot") + "," + DZMBridgeZone(player, names, "RightLeg") + "," + DZMBridgeZone(player, names, "RightFoot");
        return "[" + zones + "]";
    }

    protected string DZMBridgeZone(PlayerBase player, TStringArray names, string zone)
    {
        if (names.Find(zone) < 0)
            return "null";
        float healthMax = player.GetMaxHealth(zone, "Health");
        if (healthMax <= 0)
            return "100.0";
        return DZMBridgeFormat(player.GetHealth(zone, "Health") / healthMax * 100.0);
    }

    // A stat as percent of its range, one decimal; 0 for a stat the player does not have.
    protected string DZMBridgePercent(PlayerStat<float> stat)
    {
        if (!stat)
            return "0.0";
        return DZMBridgeFormat(stat.GetNormalized() * 100.0);
    }

    protected string DZMBridgeFlag(bool value)
    {
        if (value)
            return "1";
        return "0";
    }

    // The illnesses and conditions the player has, as a list of short names.
    protected string DZMBridgeEffects(PlayerBase player)
    {
        ModifiersManager modifiers = player.GetModifiersManager();
        if (!modifiers)
            return "[]";

        string list = "";
        DZMBridgeEffect(modifiers, eModifiers.MDF_CHOLERA, "cholera", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_INFLUENZA, "influenza", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_COMMON_COLD, "cold", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_SALMONELLA, "salmonella", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_PNEUMONIA, "pneumonia", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_POISONING, "poisoning", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_HEMOLYTIC_REACTION, "hemolytic", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_BRAIN, "brain", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_FEVER, "fever", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_BURNING, "burning", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_AREAEXPOSURE, "contaminated", list);
        // Hunger and thirst are not modifiers that come and go: those run all the time. The needs say it.
        PlayerStat<float> energy = player.GetStatEnergy();
        if (energy && energy.Get() <= PlayerConstants.LOW_ENERGY_THRESHOLD)
            DZMBridgeAddEffect("hungry", list);
        PlayerStat<float> water = player.GetStatWater();
        if (water && water.Get() <= PlayerConstants.LOW_WATER_THRESHOLD)
            DZMBridgeAddEffect("thirsty", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_BROKEN_ARMS, "brokenArms", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_WOUND_INFECTION, "infection", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_WOUND_INFECTION1, "infection", list);
        DZMBridgeEffect(modifiers, eModifiers.MDF_WOUND_INFECTION2, "infection", list);
        return "[" + list + "]";
    }

    protected void DZMBridgeEffect(ModifiersManager modifiers, eModifiers modifier, string name, out string list)
    {
        // Not every modifier of the list is in use: IsModifierActive on one that is not registered would read a null.
        ModifierBase active = modifiers.GetModifier(modifier);
        if (!active || !active.IsActive())
            return;
        DZMBridgeAddEffect(name, list);
    }

    protected void DZMBridgeAddEffect(string name, out string list)
    {
        // The three stages of a wound infection are one entry.
        if (list.Contains("\"" + name + "\""))
            return;
        if (list != "")
            list += ",";
        list += "\"" + name + "\"";
    }

    protected string DZMBridgeFormat(float value)
    {
        int scaled = Math.Round(value * 10.0);
        bool negative = scaled < 0;
        if (negative)
            scaled = -scaled;

        string result = string.Format("%1.%2", scaled / 10, scaled % 10);
        if (negative)
            result = "-" + result;
        return result;
    }
};
