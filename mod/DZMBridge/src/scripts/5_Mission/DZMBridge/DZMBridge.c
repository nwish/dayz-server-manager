class DZMBridgeConfig
{
    bool enabled;
    int intervalSeconds;
};

modded class MissionServer
{
    protected static const string DZM_BRIDGE_DIRECTORY = "$profile:DZMBridge";
    protected static const string DZM_BRIDGE_CONFIG = "$profile:DZMBridge/config.json";
    protected static const string DZM_BRIDGE_LIVE = "$profile:DZMBridge/live.json";

    protected bool m_DZMBridgeEnabled;
    protected float m_DZMBridgeInterval;
    protected float m_DZMBridgeElapsed;
    protected int m_DZMBridgeSequence;
    protected ref array<Man> m_DZMBridgePlayers;

    override void OnInit()
    {
        super.OnInit();

        m_DZMBridgeEnabled = false;
        m_DZMBridgeInterval = 1.0;
        m_DZMBridgeElapsed = 0.0;
        m_DZMBridgeSequence = 0;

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
    }

    override void OnUpdate(float timeslice)
    {
        super.OnUpdate(timeslice);

        if (!m_DZMBridgeEnabled)
            return;

        m_DZMBridgeElapsed += timeslice;
        if (m_DZMBridgeElapsed < m_DZMBridgeInterval)
            return;

        m_DZMBridgeElapsed -= m_DZMBridgeInterval;
        DZMBridgeWriteLiveData();
    }

    protected void DZMBridgeWriteLiveData()
    {
        m_DZMBridgeSequence++;
        string output = "{\"version\":1,\"seq\":" + m_DZMBridgeSequence + ",\"players\":[";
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
            output += ",\"shock\":" + DZMBridgeFormat(player.GetHealth("", "Shock")) + DZMBridgeDetails(player) + "}";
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

    // The needs and condition of a player, as further fields of the player's entry, each cut to what a window of details shows.
    protected string DZMBridgeDetails(PlayerBase player)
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
            details += ",\"hands\":\"" + hands.GetType() + "\"";

        details += ",\"effects\":" + DZMBridgeEffects(player);
        return details;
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
