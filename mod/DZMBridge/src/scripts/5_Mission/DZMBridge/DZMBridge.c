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
            output += ",\"shock\":" + DZMBridgeFormat(player.GetHealth("", "Shock")) + "}";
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
